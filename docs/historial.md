# PlanMark · historial de funcionalidades

Registro numerado de lo hecho, en orden (desde el nº 1). Los «nº N» que aparecen en `CLAUDE.md`, en el código y en los
comentarios remiten a este archivo. Cada funcionalidad o decisión importante nueva se añade **al final**, con el número siguiente,
en el mismo commit que el cambio.

1. App base: proyectos, panel, planos (PDF multipágina/imagen), visor con tareas en plano, lista/tablero,
   CSV, informe imprimible, equipo, ajustes, copia de seguridad JSON, proyecto de ejemplo.
2. Servidor multiusuario: cuentas, invitaciones por email (sin envío de correo), roles, sincronización.
3. Calidad original de planos (PDF vectorial al hacer zoom).
4. Anotaciones (lápiz, rotulador, línea, flecha, rectángulo, elipse, nube, texto, borrador, 10 colores, 3 grosores, deshacer).
5. Pulsación larga para seleccionar, mover, redimensionar, recolorear y borrar anotaciones.
6. Mediciones: calibración (cota conocida o escala 1:N con tamaño real del papel), distancia, recorrido, área.
7. Historial de versiones de planos y comparación.
8. Fotos en el plano (cámara o galería), visor con deslizamiento, crear tarea desde fotos.
9. Cámara integrada en la app (funciona en GitHub Pages; probado por el usuario en Android).
10. Ajustes de diseño para móvil y tablet (barra del visor en 2 filas, tareas como tarjetas, filtros plegados).
11. Anotar fotos (mismas herramientas sin mediciones).
12. Partes e inspecciones: parte diario, calidad, seguridad, plantillas propias, firma, cierre, PDF,
    tarea desde no conformidad.
13. Zoom en el editor de fotos: pellizco con dos dedos (zoom + paneo, cancela el trazo en curso), rueda del
    ratón y botones −/100%/+ (hasta 800 %). `mountAnnotatedPhoto` expone `zoomAt/panBy/resetZoom/onZoom`.
14. Almacenamiento persistente del navegador; permisos de la carpeta de datos en Docker.
15. Descargar planos en PDF con anotaciones, mediciones y pines de tareas en la calidad original: botón ⤓ del
    visor (plano actual) y «Descargar PDF» en Planos (varios en un PDF). La página PDF original se copia con
    pdf-lib (vectorial) y encima se dibuja en vectorial con la matriz inversa de `viewport.transform` de pdf.js
    (funciona con páginas giradas). Imágenes: se incrustan sin recomprimir. Fotos en el plano no se incluyen.
16. Carpetas y subcarpetas de planos (especialidad › subespecialidad, sin límite de niveles). `sheet.folder` guarda
    la ruta (`Instalaciones/Climatización`, `''` = raíz); las carpetas vacías se guardan en el almacén `folders`
    (los miembros no pueden editar el documento del proyecto). Navegación por carpetas con migas en Planos
    (`#/p/:id/plans?f=<ruta>`), crear/renombrar/mover/eliminar (al eliminar, el contenido sube un nivel),
    subir planos a la carpeta actual o a una subcarpeta nueva, búsqueda global, el visor vuelve a la carpeta
    del plano y agrupa el selector de planos por carpeta. Datos antiguos («Arquitectura») siguen valiendo.
17. Pulsación larga sobre una foto del plano → menú (Ver / Mover / Eliminar; `photoPinMenu`, `deletePhotoPin` en
    `photopins.js`). «Mover» activa el modo `movephoto` del visor: tocar el nuevo punto o arrastrar esa foto;
    aviso con botón Cancelar. Las fotos ya **no** se arrastran en modo normal (evita moverlas sin querer al
    desplazar el plano); los pines de tareas sí. Solo para quien puede editar.
18. Fotos en alta resolución: la cámara integrada usa `ImageCapture.takePhoto()` con el tamaño máximo de
    `getPhotoCapabilities()` (sensor completo en Chrome Android); si falla, fotograma del vídeo pedido a 4096×3072.
    Muestra los Mpx en la cámara (tras la 1.ª foto, el tamaño real). `savePhotos` guarda el archivo original sin
    recomprimir (JPEG/PNG/WebP, con EXIF) salvo que en Ajustes › Calidad de las fotos se elija «Optimizada»
    (2560 px). Ajuste por dispositivo en `localStorage` (`obraplan.photoQuality`), por defecto «Original».
19. Zoom en los visores de fotos (plano, tarea, parte): `mountAnnotatedPhoto(..., { zoomable: true, onSwipe })`
    añade pellizco, doble toque, arrastrar para desplazar con zoom, deslizar para pasar de foto (solo sin zoom)
    y botones −/100%/+. En PC: **Ctrl + rueda** amplía (también el pellizco del touchpad, que llega como
    wheel con ctrlKey); la rueda sin Ctrl desplaza la foto ampliada (`photoWheel`, también en el editor).
20. Botón/gesto **Atrás** del móvil: cierra la capa de arriba (diálogos, visor de fotos, editor de anotaciones,
    cámara, ficha de tarea) en vez de cambiar de pantalla. `trackOverlay(el, close)` en `ui.js` hace
    `pushState` con `{ ovl: id }` (ids crecientes desde `Date.now()`); en `popstate` se cierran las capas con
    id mayor que la entrada a la que se vuelve y se saltan entradas de capas ya cerradas. Si la capa se cierra
    desde la app (detectado con MutationObserver), se hace `history.back()` solo si su entrada sigue siendo la
    actual. Cámara: Atrás conserva las fotos hechas. Editor: Atrás = «Listo».
21. Avisos de tareas pendientes (notificaciones del sistema). Alta = urgente: 4/día repartidos en el horario
    (8:00 · 10:20 · 12:40 · 15:00 por defecto); media: 2/día (9:00 · 13:00); baja: ninguno. Cualquier tarea
    pendiente pasa a urgente si falta ≤ 1 día para `dueDate` o está vencida (no cambia su prioridad guardada).
    Lunes a viernes (sábado/domingo opcionales). Ajustes › Avisos de tareas (por dispositivo; horario, días,
    «solo asignadas a mí» en modo equipo por email del miembro). Config y última comprobación en Cache API
    (`obraplan-reminders`, compartida con el SW; `sw.js` ya no borra cachés que no empiecen por `obraplan-v`).
    **Sin servidor push**: avisa con la app abierta/en segundo plano (cada minuto), al reabrirla (lo pendiente
    de hoy, una vez por tarea) y, con la app instalada en Chrome Android, por `periodicsync` (frecuencia que
    decide el navegador, poco fiable). Aviso → `#/p/:id/tasks?task=<id>` abre la ficha de la tarea.
22. La app empieza siempre en la lista de proyectos: `start_url` = `./#/` y, al abrir la app (marca en
    `sessionStorage` `obraplan.started`; no al recargar), una dirección de proyecto sin `?` se cambia a `#/`
    (los enlaces con parámetros, como los de los avisos, se respetan). (La antigua barra `.mobile-project-bar` se sustituyó
    por la `.appbar` con ☰ del nº 31.)
23. Zoom en la cámara integrada: pellizco sobre la imagen o botón 1× → 2× → 5×. Si la cámara ofrece `zoom` en
    `track.getCapabilities()` (Chrome Android) se usa `applyConstraints({ advanced: [{ zoom }] })` (en cola, solo
    el último valor) y la foto sale a resolución completa; si no, zoom digital: la vista previa se escala con CSS
    y la foto se recorta al centro (menos píxeles). Para que el pellizco no amplíe la página (el disparador
    quedaba fuera de pantalla), mientras la cámara está abierta: `touch-action: none`, `touchmove` con
    `preventDefault` y la meta viewport con `maximum-scale=1, user-scalable=no` (se restaura al cerrar).
24. Actualizaciones que llegan enseguida: el SW pide los archivos propios con `cache: 'no-cache'` (GitHub Pages
    envía `max-age=600` y el teléfono podía seguir con la versión anterior; el vídeo del usuario mostraba la
    cámara sin el botón de zoom), instala con `cache: 'reload'`, se registra con `updateViaCache: 'none'` y
    busca actualización al volver a la app; en `controllerchange` (había versión anterior) la página se recarga
    sola cuando no hay nada abierto encima. ⚙ › Acerca de la app muestra la versión (nombre de la caché
    `obraplan-vNN`): **subir `CACHE` en `sw.js` con cada cambio**.
25. Menú de cámaras en la cámara integrada: el botón de Mpx (arriba) despliega las cámaras que expone el
    navegador con su resolución máxima (la mayor entre `getPhotoCapabilities` y la máxima de vídeo). La primera
    vez se abre cada cámara un instante para medirla (`probeCamera`; el teléfono no abre dos a la vez, así que
    se para la actual y se reanuda), y se guarda en `localStorage` (`obraplan.cameraCaps`). La elegida se recuerda
    (`obraplan.cameraId`, `deviceId` exacto; si ya no existe, vuelve a la trasera). Nombres por `facingMode` o
    por la etiqueta del dispositivo («facing back/front» en Android). Android puede no exponer todas las cámaras.
26. Rehacer (↷) junto a Deshacer en las anotaciones del plano y de las fotos. `markup.js` guarda `undoStack` y
    `redoStack`; `applyHistory` aplica una entrada y devuelve la contraria (add ↔ del, edit ↔ edit). Una acción
    nueva (`record`) vacía `redoStack`. Al volver a crear una anotación borrada cambia su id: se actualizan las
    referencias en ambas pilas. `onTap` (editor de fotos) ya no ignora toques seguidos: solo descarta el `click`
    que sigue al `pointerup` del mismo toque (antes, dos toques rápidos en Deshacer contaban como uno).
27. Deshacer/rehacer en el visor del plano (↶ ↷ en la barra, fila 1 en móvil) con historial común `hist` en
    `viewer.js`: anotaciones (markup.js avisa con `onRecord`; el turno se delega a `markup.undo/redo`), fotos del
    plano (añadir, mover, borrar punto, quitar o añadir fotos de un punto: `{ src:'photo', ref, before, after }`)
    y pines de tareas movidos. Un punto borrado se recupera con **id nuevo** (el servidor no resucita
    documentos borrados); `ref` compartido actualiza el id en todo el historial. Los archivos de fotos borradas
    no se eliminan hasta **salir del plano** (`hashchange`/`pagehide` → `purgePhotoFiles` de los que ya no use
    ningún punto); si la app se cierra de golpe quedan archivos huérfanos (solo ocupan espacio).
    `deletePhotoPin(ctx, pin, { keepFiles })` y `openPhotoViewer(..., { record, deferFiles })`.
28. Lupa al dibujar con el dedo (no con ratón ni al pellizcar), en el plano y en el editor de fotos: círculo de
    132 px a 2,5× lo que se ve en pantalla, ~70 px encima del dedo (a un lado si no cabe), con cruz en el punto
    del trazo. Contenido: la imagen base, una copia del lienzo `canvas.hires` del PDF (nítido con zoom) y las
    anotaciones con `<use href="#id">` a los grupos `markups-saved`/`markups-draft` (se ve el trazo en curso).
    Se muestra en dibujo y al mover/redimensionar una anotación seleccionada.
29. Herramienta «Recortar resaltado» (paso 1, en el visor del plano; no en el editor de fotos): recuadro
    transparente que se mueve y redimensiona (8 tiradores, fuera oscurecido) y dos botones: «Borrar dentro»
    (añade un `cut`; si la anotación queda entera dentro, se borra) y «Dejar solo dentro» (interseca `keep`).
    Afecta a rotulador, lápiz, línea, flecha y formas (no textos ni mediciones). Los botones responden también
    a `pointerup` (el usuario informó «no recorta» en Android: el primer clic tras arrastrar se perdía). Datos: `m.clip = { keep: [x0,y0,x1,y1] | null, cuts: [[...]] }` (0-1); el trazo no se modifica.
    SVG: `<clipPath>` anidados (cada cut = todo el plano menos su recuadro, `clip-rule="evenodd"`); PDF:
    `W n` para keep y `W* n` por cada cut (`withClip` en `exportplan.js`). Selección/borrador ignoran la zona
    recortada; mover o redimensionar la anotación mueve también sus recortes. Historial: entrada `batch`
    (un recorte que afecta a varias anotaciones se deshace de una vez); `applyHistory` de `edit` ahora quita
    las propiedades que no estaban antes (p. ej. `clip`).

30. Cuentas y acceso (modo equipo). **Mi cuenta** (`#/account`, avatar de la barra o Ajustes › Tu cuenta): nombre
    (`PATCH /api/me`), email y contraseña (piden la contraseña; cambiarla cierra las demás sesiones), dispositivos con
    sesión abierta (`sessions.agent` = User-Agent, `describeAgent` → «Chrome · Android»; id público = sha256(token)[0:16],
    nunca se devuelve el token) con cierre individual o de todos los demás, eliminar cuenta (bloqueado si es el único
    admin de un proyecto con más personas; los proyectos donde está solo se borran con `wipeProject`).
    **Recuperar contraseña sin correo**: 8 códigos de recuperación `ABCD-EFGH` (hash sha256, un uso, se regeneran) o código
    de restablecimiento `npm run admin -- reset-password` (tabla `reset_codes`, 24 h); `POST /api/recover` cierra todas
    las sesiones. Bloqueo por cuenta: 8 fallos en 15 min (en memoria), además del límite por IP (`ipLimit`, 30/10 min).
    **Enlaces de invitación** (tabla `invite_links`, rol + 1/7/30 días, contador de usos): Equipo › Acceso › «Crear enlace»
    (comparte con `navigator.share` o copia). `#/invite/<token>`: sin sesión muestra el proyecto y registra/entra y se une;
    con sesión acepta y abre el proyecto; en modo local avisa de que necesita el servidor. Un enlace nunca baja un rol.
    Login: ver/ocultar contraseña (`passwordField`/`bindPasswordToggles` en `auth.js`), conserva el email al cambiar de modo.

31. Interfaz al estilo de las apps de obra (referencia: vídeo de Fieldwire del usuario, sin copiar marca ni nombre).
    **Tema oscuro por defecto** (grises neutros, acento azul `#3f8cff`); Ajustes › Apariencia: Oscuro / Claro / Como el
    sistema (`localStorage obraplan.theme`, aplicado por un script en `index.html` antes de pintar; hoy lo gestiona `theme.js`,
    nº 39). Variables nuevas `--bar`/`--bar-text` (barras siempre oscuras). **Sin barra inferior**: en el móvil, barra
    superior `.appbar` (☰ + sección + proyecto) y el menú lateral `.sidebar` se desliza (`openDrawer` en `app.js`, cierra con
    Atrás vía `trackOverlay` sobre `.drawer-scrim`); en escritorio el mismo menú queda fijo. El menú incluye accesos a
    tareas con número (Mis tareas —solo modo equipo, por email del miembro—, abiertas, vencidas, todas): enlazan a
    `#/p/:id/tasks?status=…|overdue=1|assignee=…`, que `renderTasks(view, ctx, params)` aplica una vez por enlace.
    Títulos de sección con `.sec-title` se ocultan en el móvil (ya están en la barra). Botón flotante `.fab` (Proyectos,
    Planos con menú «Subir planos / Nueva carpeta»).
    **Planos**: árbol de carpetas desplegables en la misma pantalla (estado en `sessionStorage obraplan.plansOpen.<pid>`);
    `?f=<ruta>` despliega esa carpeta y sus superiores y se desplaza a ella. ⋮ de carpeta = hoja de acciones (subir aquí,
    subcarpeta, descargar PDF, renombrar/mover/eliminar). Miniaturas en 2 columnas con globo de tareas abiertas.
    **Visor**: barra superior oscura (← · selector de plano como título · 👁 capas: estados, fotos, anotaciones · ⋮ lista,
    comparar, PDF, ajustar). Barra vertical `#view-rail` a la derecha (tarea, foto, anotar, ↶ ↷, zoom solo con ratón,
    plegar ▾ recordado en `obraplan.railCollapsed`). Chip de versión abajo a la izquierda (abre la comparación). Al anotar,
    `#markup-bar` es una capa (`.markup-layer`) con la barra `.markup-rail`: mover, grupos con desplegable a la izquierda
    (`railGroup`: dibujo, formas, medición; muestran la última herramienta del grupo), texto, recortar, color/grosor, ↶ ↷,
    ✓; abajo `.markup-ctx` con escala, Terminar y botones de recorte. Los botones conservan `data-tool/data-color/
    data-width` e ids, así que la lógica de `markup.js` no cambió. **Cuidado**: el `pointerdown` en captura del lienzo
    (cierra menús) debe ignorar los toques sobre las barras, o se pierde el clic en el desplegable.
32. Al abrir un proyecto se entra en **Planos** (no en Panel): enlaces de la lista de proyectos a `#/p/:id/plans` y
    sección por defecto `plans` en `app.js` (también para `#/p/:id` sin sección, p. ej. tras unirse con una invitación).
33. Crear carpeta a la vista en Planos (el usuario no encontraba la opción del botón +): recuadro «Nueva carpeta» al final de
    la lista de carpetas (`#add-folder`) y botón de carpeta junto al buscador también en el móvil (`#new-folder`).
34. PDF de varias páginas: al subirlo, `uploadDialog` cuenta las páginas (`pdfPageCount` en `media.js`) y, por cada PDF
    con más de una, muestra un aviso con dos opciones obligatorias (`mode-<i>`): **separar** (un plano por página, como
    antes) o **mantener en un solo documento**. Documento = las páginas siguen siendo `sheets` independientes (tareas,
    anotaciones, escala y versiones por página) con `docId`, `docName` y `docPage`. En Planos se muestran como una
    tarjeta (`docCard`, «N págs.»; `docPages(ctx, docId)`, `countPlans` cuenta cada documento una vez); su ⋮ abre
    `docDialog` (renombrar, mover todas, editar una página, **separar** —quita `docId/docName/docPage`— o eliminar todo con
    `deleteSheet`). En el visor, `.page-nav` (‹ Pág. 2 / 5 ›) enlaza con las páginas hermanas; oculto al anotar.
    (Desde la v189, nº 184, la pregunta solo sale cuando el recuento confirma varias páginas; si falla, se separa.) Opción: «Mantener en un solo archivo».
35. Flash en la cámara integrada: 3 botones (`.camera-flashbar`, `FLASH_MODES` en `camera.js`) apagado / al disparar /
    siempre encendido; se recuerda en `localStorage obraplan.flashMode`. «Al disparar»: `takePhoto({ fillLightMode: 'flash' })`
    si `getPhotoCapabilities().fillLightMode` incluye `flash`; si no, se enciende la linterna (`applyConstraints({ advanced:
    [{ torch }] })`, si `getCapabilities().torch`) 700 ms antes de la foto y se apaga después. «Siempre»: linterna encendida
    (se vuelve a encender tras cada foto y al cambiar de cámara; se apaga al cerrar). Sin flash (p. ej. frontal) los botones
    se atenúan y avisan. Probado con cámara simulada (no hay flash real en las pruebas): confirmar en el teléfono.
36. Enlaces y adjuntos en el plano (botón 🔗 de la barra del visor, desplegable «Enlace a otro plano» / «Adjuntar video o
    archivo»; modos `link`/`attach`/`movelink`). Son markups: `{ type:'link', points, targetSheetId, label }` (punto rosa con
    el nombre del plano destino, que se lee en vivo; tocar → abre ese plano; si se borró, gris tachado) y `{ type:'attach',
    points, fileIds, caption }` (clip morado con contador; tocar → `openAttachViewer`: video con reproductor, imágenes, el
    resto Abrir/Descargar; añadir/quitar archivos). Pulsación larga → `linkPinMenu` (abrir, cambiar destino, mover, eliminar).
    Capa «Enlaces y adjuntos» en 👁. `markup.js` y `exportplan.js` excluyen `photo`, `link` y `attach` de los dibujos;
    `deleteSheet` borra también `fileIds`; la importación de copias reasigna `fileIds` y `targetSheetId`.
    **Videos**: `video.js` los reduce a 720p (lado largo ≤ 1280, corto ≤ 720) y 30 fps antes de guardarlos (lienzo +
    `canvas.captureStream(30)` + audio por Web Audio sin sonar + `MediaRecorder` a 2,5 Mbps; MP4/H.264 si el navegador lo
    admite, si no WebM o MP4/VP9). Tarda lo que dura el video (pide `wakeLock`, se puede cancelar). Si ya es ≤ 720p y ligero
    (≤ 3,5 Mbps) se guarda tal cual; si falla, se guarda el original con aviso. Prueba: 1080p60 de 3 MB → 1280×720 a ~30 fps
    de 0,7 MB. Sin historial ↶ ↷ para enlaces y adjuntos.
37. Sin zoom de página en toda la app (el usuario no quiere que los menús se amplíen): meta viewport con `maximum-scale=1,
    user-scalable=no` en `index.html`, `touch-action: manipulation` en `html` (sin zoom por doble toque) y `gesturestart`
    bloqueado para Safari. El zoom queda solo donde la app lo implementa: visor de planos, visores y editor de fotos, y
    ahora también las **imágenes adjuntas** (`openAttachViewer` usa `mountAnnotatedPhoto(..., { zoomable: true })`).
    Videos: pantalla completa del reproductor; PDF y otros archivos: «Abrir» en el visor del sistema (con su propio zoom).
    Nota: si en Android está activado «Forzar zoom» en Accesibilidad de Chrome, el navegador ignora el bloqueo.
38. Acabado visual tipo macOS (bloque final de `styles.css`): tipografía del sistema (`-apple-system`… SF Pro en Mac/iPhone,
    Roboto en Android), vidrio esmerilado (`backdrop-filter`) en barras, barra vertical, desplegables, menús y fondo de los
    diálogos (`--glass`, `--glass-bar`, `--glass-border`, `--shadow-lg`), curvas `--ease-out` / `--ease-spring`.
    Transiciones: entrada de pantalla (`view-in` en los hijos de `#view`, **no** en `#view`: un `transform` en él movería el
    `.fab` fijo), diálogos con zoom suave y **cierre animado** (`modal().close` añade `.closing`, `inert` y quita el nodo a los
    190 ms), hojas inferiores con asa que suben/bajan, carpetas que se despliegan, miniaturas que aparecen escalonadas,
    menús del visor y desplegables con rebote, botones que se encogen al pulsar. `prefers-reduced-motion` las desactiva.
    **Notificaciones** (`toast(msg, type, { title, duration })` en `ui.js`): tarjetas arriba (a la derecha en escritorio,
    centradas en el móvil) con icono de color por tipo (`ok`, `error`, `warn`, `info`), título y texto, máximo 4 apiladas,
    se cierran tocándolas o deslizándolas. `progressToast(title, msg)` → `{ update(msg, frac), done(msg, title), fail(msg) }`
    con barra (indeterminada si `frac` es null). **Subir planos** ya no bloquea: el diálogo se cierra al pulsar «Subir» y
    `uploadInBackground` muestra el avance por archivo y página; al terminar refresca la lista si se sigue en Planos.
39. **Temas** (**sustituido por el nº 51**; ⚙ › Apariencia y temas, nº 41; por dispositivo y sincronizados con la cuenta). `theme.js`: config
    `{ mode, preset, custom: { accent, bar, bg } }` en `localStorage obraplan.themeConfig` (el modo también en `obraplan.theme`).
    9 predefinidos (`PRESETS`: Predeterminado, Obra, Bosque, Turquesa, Violeta, Rojo y con fondo propio Medianoche, Grafito,
    Arena) y **Personalizado** con selectores de color (principal, barras y fondo opcional; se ve al momento mientras se
    elige). `applyTheme` pone variables en `<html style>` (ganan a las de la hoja): `--accent`, `--accent-hover`,
    `--on-accent` (texto oscuro o blanco según la luminancia), `--bar`, `--bar-text`, `--glass-bar`, `--accent-soft`; con
    fondo propio también `--bg/--surface/--surface-2/--border/--text/--muted/--glass` (mezclas `color-mix`) y el esquema
    (`data-theme`) lo decide la luminancia del fondo. Las variables calculadas se guardan en `obraplan.themeVars` y el script
    de `index.html` las aplica antes de pintar (sin destellos) y cambia `meta theme-color`. Usar `var(--on-accent)` en
    cualquier texto nuevo sobre `--accent` y `var(--bar-text)` sobre `--bar` (no `#fff` fijo).
    **Barra de navegación de Android** (app instalada): la página no puede cambiarla; Chrome usa `theme_color` del
    manifiesto, guardado al instalar. `applyTheme` guarda `{ theme_color: --bar, background_color: fondo }` en la Cache API
    (`obraplan-theme/theme.json`) y `sw.js` (`themedManifest`) sirve `manifest.webmanifest` con esos colores; Chrome aplica
    el cambio cuando actualiza la app instalada (comprobación al abrirla, como mucho ~1 vez al día; puede tardar) o al
    reinstalarla. La barra de estado (arriba) sí cambia al momento con `meta theme-color`.
40. **Copia de seguridad en Google Drive** (modo local; con servidor no se programa). `drivebackup.js`: inicio de sesión
    con Google Identity Services (`accounts.google.com/gsi/client`, token de 1 h, permiso `drive.file`: solo ve lo que crea
    la app) y API REST de Drive con `fetch`. En Drive: carpeta «ObraPlan - Copia de seguridad» con `datos.json` (todos los
    almacenes; de `files` solo los metadatos) que se **reemplaza** (Drive guarda versiones) y subcarpeta `archivos/` con un
    archivo por blob (nombre = id local): **incremental**, solo sube los que faltan y borra los que ya no existen
    (multiparte ≤ 5 MB, reanudable si es mayor). `restoreBackup` descarga datos y archivos que falten y los escribe con el
    mismo id. Estado en `localStorage obraplan.driveBackup` (`hour/minute` —21:00 por defecto—, `enabled`, `connected`,
    `uploaded` para estimar sin conexión, `lastDay/lastBackup/lastBytes`, `skipDay`, `waitWifi`, `snoozeUntil`).
    `backupui.js`: aviso (`promptBackup`) con el tamaño por subir y la conexión (`navigator.connection.type`: WiFi / datos /
    desconocida) → «Hacer copia ahora» (progreso en `progressToast`), «Esperar a tener WiFi» (vuelve a preguntar al cambiar a
    WiFi; sin API de conexión, en 1 h), «Hoy no». `startBackupScheduler` comprueba cada minuto, al volver a la app y al
    cambiar de red; con la app en segundo plano manda una notificación del sistema (una vez al día). Ajustes › Copia en
    Google Drive: conectar, hora, hacer copia, restaurar, desconectar.
    **Falta el ID de cliente de OAuth**: `GOOGLE_CLIENT_ID` en `drivebackup.js` está vacío (la tarjeta lo explica). Pasos
    para el usuario: Google Cloud › proyecto › habilitar Google Drive API › pantalla de consentimiento (Externo, su correo
    como usuario de prueba) › Credenciales › ID de cliente OAuth «Aplicación web» con origen `https://crisfervas.github.io`.
    Probado con un Drive simulado (Playwright intercepta `googleapis.com` y `accounts.google.com`): 1.ª copia, incremental
    (2 subidas, 2 borrados), restaurar en un teléfono vacío, aviso al abrir tras la hora y «Hoy no».
41. **Configuración de la app** separada de la del proyecto. Botón **⚙** arriba a la derecha en la pantalla de inicio
    (y en Configuración/Mi cuenta) → menú desplegable de vidrio (`openAppMenu` en `app.js`, `appMenuHTML`, registrado con
    `trackOverlay`) con atajos a `#/config/<sección>`: perfil, apariencia y temas, fotos y cámara (calidad, flash por defecto,
    volver a detectar cámaras), avisos de tareas (`renderReminders(box)` sin ctx usa las tareas de todos los proyectos),
    copia de seguridad (Drive; en modo equipo «Sincronizar ahora»), almacenamiento (`navigator.storage.estimate/persisted`,
    planos/fotos/videos/PDF), acerca de (versión, modo, buscar actualizaciones) y **Restablecer la app**. También hay un
    acceso en el menú lateral del proyecto. Los Ajustes del proyecto quedan solo con datos, categorías, exportar y eliminar.
    **Preferencias del usuario** (`prefs.js`): claves sincronizables de localStorage (`SYNCED`: tema y modo, calidad de
    fotos, flash, herramienta de anotación, visibilidad de anotaciones, barra del visor plegada, nombre) + horario de la
    copia de Drive + horario de avisos (Cache API). `exportPrefs/importPrefs` y marca `obraplan.prefsAt`.
    Modo equipo: columna `users.prefs` (migración), `GET /api/me` devuelve `prefs`, `PUT /api/me/prefs` (≤ 64 KB);
    `startPrefsSync(api, remote)` aplica las de la cuenta si son más nuevas y sube los cambios locales (comprobación cada
    5 s y al ocultar la app). Modo local: van dentro de `datos.json` de la copia de Drive y se aplican al restaurar.
    `resetPrefs` borra esas claves y las propias del dispositivo (`themeVars`, cámaras detectadas, estado de Drive),
    devuelve los avisos a `DEFAULTS` y borra `obraplan-theme` (manifiesto); **no toca IndexedDB** (proyectos intactos).
    Probado: restablecer conserva 1 proyecto y 2 planos; en modo equipo, tema «Bosque» claro elegido en un dispositivo
    aparece solo al iniciar sesión en otro.
42. **Copia en el dispositivo** (Configuración › Copia de seguridad, bloque «En este dispositivo»). `devicebackup.js` crea un
    **.zip sin compresión** con la misma estructura que Drive (`datos.json` con todos los almacenes y las preferencias +
    `archivos/<id>`), montado con trozos de `Blob` (no carga todo en memoria) y CRC32 leyendo por partes; límite 4 GB (sin
    zip64). Destino por defecto: **descarga** a Descargas como `ObraPlan-copia-AAAA-MM-DD.zip` (la web no puede borrar las
    anteriores). Si existe `showDirectoryPicker` (Chrome escritorio y Chrome Android reciente), «Elegir carpeta» guarda el
    `FileSystemDirectoryHandle` en `meta` (`backupFolder`; y en memoria por si no se puede guardar) y cada copia escribe
    `ObraPlan-copia-de-seguridad.zip` **reemplazando** la anterior (pide permiso si hace falta, tras un toque); «Usar
    Descargas» lo olvida. Sin esa API se explica la opción de Chrome «Preguntar dónde guardar los archivos».
    `restoreFromZip` lee el directorio central del zip y escribe datos, archivos y preferencias con sus ids.
    Copia diaria (`backupState`): `enabled`, hora y destinos `device` (por defecto sí) y Drive si está conectado; el aviso
    muestra el tamaño por destino (el del dispositivo «no gasta datos»); «Esperar a tener WiFi» guarda ya en el dispositivo y
    deja la subida a Drive para cuando haya WiFi (`waitWifi`, se revisa antes que `backupDue`). El programador funciona
    también sin ID de Google. Probado: zip válido (`unzip -t`), restaurar en un teléfono vacío (1 proyecto, 2 planos,
    4 archivos, 10 tareas), carpeta simulada con dos copias → un solo archivo.
43. Añadir responsable desde la tarea: los desplegables «Responsable» (nueva tarea y ficha) tienen la opción
    «＋ Añadir persona...» (`NEW_MEMBER` en `taskDetail.js`, solo si se puede editar) que abre `quickAddMember` (nombre,
    empresa, cargo, teléfono), lo guarda en `members` del proyecto (si ya existe ese nombre, reutiliza la persona), lo añade
    a `ctx.members` y lo deja elegido; en la ficha se guarda como cambio normal («Asignada a …»). `bindNewMember` usa un
    listener en captura para interceptar la opción antes del guardado genérico.
44. **Ficha de tarea informativa y autoría.** Arreglo: el menú lateral nuevo usaba la clase `drawer-open` en `.shell`, la
    misma que la ficha de tarea pone en `body` → al tocar un pin se abría el menú encima; ahora el menú usa `nav-open`.
    La ficha (`taskDetail.js`) se abre en modo **vista** (`renderView`: estado, responsable con avatar, categoría, fechas,
    ubicación, etiquetas, creada por, descripción, plano, lista de verificación, fotos con zoom, comentarios, historial
    plegado). **«Editar»** solo si `canModifyTask` (permiso de escritura + `isTaskOwner`) → `renderEdit` (el formulario de
    antes, con «Listo» para volver; `drawer.dataset.mode`). Los demás ven «🔒 Solo X puede modificar esta tarea» y pueden
    **comentar**. `createTask` guarda `createdById` (`currentUserId()` de `sync.js`: id del usuario o `'local'` sin servidor)
    y `createdBy` (nombre). Tareas antiguas sin autor o `'local'`: editables por cualquiera con permiso. También se limita:
    arrastrar el pin en el plano y los cambios/eliminación en bloque de la lista (se saltan las ajenas con aviso).
    **Servidor**: al crear una tarea pone `createdById = user.id`; si otro usuario envía cambios de una tarea ajena solo se
    aceptan comentarios (y su línea «Comentario…» del historial) y se le devuelve la versión del servidor; borrarla se rechaza
    («solo quien creó la tarea puede eliminarla»). Test nuevo en `api.test.js`; el de roles ahora edita una tarea propia.
45. **Papelera y acabado de ventanas/avisos.** Eliminar un plano o un documento ya **no borra**: `trashSheets` (plans.js)
    pone `trashedAt`/`trashedBy` en los `sheets` (se sincroniza como un campo más). `loadContext` separa `ctx.sheets` (sin
    papelera; todo lo demás los ignora: listas, visor, selectores, enlaces → «Plano eliminado») y `ctx.trash`. Sus tareas,
    anotaciones, fotos y archivos se conservan; al restaurar (`restoreSheet` quita los campos) todo vuelve igual.
    Pantalla **Papelera** (`views/trash.js`, ruta `#/p/:id/trash`, en el menú lateral con contador y botón 🗑 con globo en
    Planos): agrupa las páginas de un documento, muestra cuándo y quién lo eliminó y los días que le quedan; Restaurar
    (aviso con «Abrir»), Eliminar definitivamente (`purgeSheet`, el borrado completo de antes) y Vaciar papelera. Lo que
    lleva > 30 días se borra solo (`purgeExpired` al abrir la Papelera y, en segundo plano, al abrir el proyecto).
    `releasePdf` cuenta también las páginas de la papelera antes de borrar un PDF compartido.
    **Efecto**: `throwToTrash(el, target)` en `ui.js` clona la tarjeta, la dobla (perspectiva + rotateX + escala + pliegues
    `.paper-crease`) y la lanza en arco hasta `#trash-btn`, que rebota (Web Animations; sin efecto con «reducir movimiento»).
    **Avisos**: `toast(msg, type, { action: { label, run } })` añade un botón (p. ej. «Deshacer», 7 s) y todos llevan una
    línea de tiempo restante (`.toast-timer`); entrada/salida con desenfoque y rebote, esquinas 20 px. **Ventanas**: 24 px de
    radio, apertura con zoom + desenfoque, fondo con viñeta y desenfoque, cabecera sin línea y botón ✕ redondo, hojas
    inferiores con rebote; tarjetas, carpetas y botones más redondeados.
46. **Botón Inicio y pantalla de inicio distinguible.** Botón 🏠 (`.appbar-home`, enlace a `#/`) a la derecha de la barra
    superior de cada sección del proyecto (móvil) y en la barra del visor de planos (entre 👁 y ⋮); en escritorio ya estaba en
    `.sidebar-head`. La lista de proyectos pone `body.home-screen` (`route()` en `app.js`, solo con hash `#/`): fondo degradado
    del color principal del tema (`--accent` → 72 % con negro), textos en `var(--on-accent, #fff)`, tarjetas sin borde con sombra
    y el `.fab`/`.btn-primary` invertidos (fondo `--surface`, icono `--accent`).
47. **Auditoría y sistema de mejora (fases 1 y 2).** Fase 1 (red de seguridad): ver «Proceso de trabajo» arriba
    (`check`, `release`, pruebas e2e en el repo, CI). Fase 2 (ver lo que pasa en el teléfono): `js/core/errorlog.js` se carga
    con `<script>` antes del módulo y guarda errores no controlados, promesas rechazadas y fallos de carga de recursos;
    si a los 6 s de `load` la app no arrancó (`window.__obraplanBooted` lo pone `boot()`), pinta una **pantalla de rescate**
    («tus datos no se han borrado», Recargar, Copiar informe). Con la app en marcha, cada error nuevo muestra un aviso
    «Algo ha fallado» con «Ver detalles» → `#/config/diagnostico` (máx. 1 cada 30 s). ⚙ › **Diagnóstico**: versión
    (si no hay SW, se lee de `sw.js`: «vNN (sin instalar)»), modo, espacio, protección contra borrado, recuento de datos,
    última copia, errores desplegables, «Copiar informe» (sin datos de proyectos) y «Borrar registro». Los `.catch(() => {})`
    con importancia (preferencias, restaurar, copias, papelera) ahora usan `logError`. **Aviso de copia** en la pantalla de
    inicio (modo local, con proyectos) si nunca hubo copia o la última (dispositivo o Drive) tiene ≥ 7 días: «Hacer copia
    ahora» (`doDeviceBackup`), «Opciones», «Recordar en 3 días» (`obraplan.backupNagUntil`).
    **Fallos reales encontrados por las pruebas y corregidos**: (1) proyectos/tareas de versiones antiguas sin `categories`,
    `checklist`, `photoIds`… rompían Tareas → `db.get/all/byProject` completan esos campos al leer (`normalize` en `db.js`);
    (2) `ctx.rerender()` tras cambiar de pantalla repintaba la pantalla anterior encima → comprueba `renderToken`.
    **Seguridad**: pdf.js 3.11.174 tenía la vulnerabilidad CVE-2024-4367 (JS arbitrario al abrir un PDF malicioso):
    todas las llamadas a `getDocument` llevan `isEvalSupported: false`. Resuelto en la v80 (pdf.js 4.10.38, nº 79).
48. **Iconos de colores en la Configuración de la app** (petición del usuario con una imagen de referencia): `js/core/appicons.js`
    → `appIcon(id, size)` = baldosa redondeada con degradado (`--c1` claro → `--c2` oscuro) y dibujo SVG propio en blanco
    (detalles en `currentColor` = tono oscuro). Ids = los de `CONFIG_SECTIONS` (perfil, apariencia, fotos, avisos, copia,
    almacenamiento, diagnostico, acerca, restablecer). Se usan en el menú ⚙ (40 px), la barra lateral de Configuración
    (26 px) y los títulos de cada tarjeta (30 px). CSS `.app-ico` al final de `styles.css`. Sección nueva → añadir su
    dibujo y colores en `appicons.js` (si no, usa el de «acerca»).
49. **Pantalla de inicio renovada** (`renderProjects` en `views/projects.js`; el usuario la veía «demasiado básica»):
    saludo según la hora con el nombre (`userName()`; «Yo» = sin nombre) y fecha; 4 tarjetas de resumen de todos los
    proyectos (proyectos, tareas abiertas, vencidas —roja si hay—, vencen esta semana); bloque **«Requiere atención»**
    (vencidas + las que vencen en ≤ 7 días, la más urgente primero, máx. 5, chip «Vencida hace N días / Vence mañana…»;
    tocar → `#/p/:id/tasks?task=` abre la ficha); encabezado «Proyectos» con buscador (si hay > 3) e importar (icono).
    Tarjetas de proyecto con **portada** (miniatura del primer plano por carpeta y nombre, `fileUrl(thumbId)`; sin planos,
    degradado con cuadrícula del color propio del proyecto `projectHue` —estable por id—), insignia del código, globo
    «N vencidas», barra de progreso (% de tareas cerradas), abiertas, planos y «Actualizado hoy a las…/ayer/hace N días».
    Entrada escalonada (`--i`). `html:has(body.home-screen)` pinta el color del tema al estirar la página.
    Prueba e2e «pantalla de inicio».
    **Orden** (pedido por el usuario, v50): saludo compacto → **Proyectos** primero → … (desde la v87 el resumen y «Requiere
    atención» ya no están en el inicio, nº 83).
50. Inicio: proyectos primero (ver nº 49).
51. **Temas nuevos** (sustituyen a los 9 de color y al Personalizado del nº 39; paleta aprobada por el usuario en
    https://claude.ai/artifact/2mC8pAH5iJf5RVj4nYmTi2). Modo **Claro / Oscuro / Como el sistema** (por defecto sistema) +
    tema **Sistema** (neutro tipo iOS/Android, barras claras en modo claro), **Azul Acero**, **Naranja Obra** o **Verde
    Esmeralda**; cada uno con paleta clara y oscura completa (`THEMES` en `theme.js`: bg, surface, bar, text, muted,
    accent, grad) → `schemeVars` calcula todas las variables (`--surface-2`, `--border`, `--accent-soft`, `--glass*`,
    `--grad`, `--grad-a/-b`…). `applyTheme` ya **no** usa variables en línea: escribe una hoja `<style id="theme-vars">`
    con `html:root` (claro), `@media (prefers-color-scheme: dark) html:root:not([data-theme="light"])` y
    `html:root[data-theme="dark"]` (el `html` delante gana a styles.css aunque vaya antes), así «Como el sistema» cambia
    solo; `obraplan.themeVars` = `{ css, theme, bars }` y el script de `index.html` la inserta antes de pintar y pone
    `meta theme-color` con la barra del esquema visible. Temas antiguos (`grafito`, `custom`…) → `sistema`.
    Degradado del tema en: fondo de inicio (`--grad-a/-b`), portadas sin plano, barras de progreso, `.btn-primary` y `.fab`.
    La insignia del proyecto y la portada ya no usan un color por proyecto (`projectHue` eliminado). Prueba e2e «temas».
52. **Iconos del plano proporcionales** (el usuario: «con muchas fotos o archivos se ve demasiado lleno»): pines de
    tareas, fotos, enlaces y adjuntos ya no tienen tamaño fijo en pantalla. `apply()` del visor pone
    `--inv = pinScaleFor(lado mayor del plano en px) / state.scale`; `pinScaleFor` (exportada en `viewer.js`) = 40 % con el
    plano pequeño, proporcional, 100 % desde 1600 px. Con escala < 0,7 el escenario lleva `.pins-compact` (se ocultan las
    etiquetas de los enlaces y la sombra es menor). Prueba e2e «iconos del plano».
53. **Instalación en Android**: en otro teléfono «Instalar app» se quedaba colgado. El manifiesto solo tenía un icono SVG
    (`purpose: "any maskable"`); Chrome Android genera la app instalada (WebAPK, en servidores de Google) con iconos PNG.
    Ahora: `icons/icon-192.png`, `icon-512.png` y `icon-maskable-512.png` (fondo a sangre, dibujo en la zona segura;
    generados con Playwright desde el SVG), y `id`, `scope`, `lang`, `description`; `apple-touch-icon` en `index.html`.
    `check.mjs` exige PNG 192/512, un maskable y los campos básicos; prueba e2e «instalable» (CDP
    `Page.getInstallabilityErrors`). Si vuelve a pasar: Chrome actualizado, Servicios de Google Play, o «Añadir a pantalla
    de inicio» › «Crear acceso directo» (teléfonos sin Google, p. ej. Huawei, no generan WebAPK).
54. **Cámara: varias fotos con miniaturas y vista previa** (`camera.js`; la tira de encima del disparador se quitó en el nº 137). Encima del disparador, tira `.camera-strip` con
    todas las fotos hechas (56 px, la última entra con animación y la tira se desplaza al final); a la izquierda del
    disparador, la última foto con contador (`.camera-last`). Tocar una miniatura → `.camera-preview` dentro de la cámara:
    foto grande, «2 / 5», ‹ › y deslizar para pasar, 🗑 borrar (revoca la URL; sin fotos vuelve a la cámara), tira con la
    seleccionada, «Seguir haciendo fotos» y «Listo (n)». Registrada con `trackOverlay`: Atrás vuelve a la cámara. El zoom
    1× sube cuando hay tira. Prueba e2e `tests/e2e/camera.test.mjs` (cámara simulada de Chromium).
55. **Sin contador en las fotos del plano** (el icono de cámara basta; los adjuntos lo conservan) y **transiciones al
    estilo macOS**: cambios de pantalla con la API **View Transitions** (`navigate.transition(route)` en `app.js`, en
    `hashchange`): `navDepth` (inicio 0, sección/config 1, plano/parte/plantilla 2) decide `html[data-nav]` = `zoom-in`
    (abrir proyecto: la nueva se amplía desde .92, la vieja se agranda con desenfoque), `zoom-out` (volver al inicio),
    `push` (entra desde la derecha con sombra), `pop` (sale por la derecha) o `fade` (secciones hermanas). La captura
    nueva se toma al pintar o como mucho a los 350 ms; errores de la ruta → registro («Navegación»). Barras superiores
    (`view-transition-name: topbar`), menú lateral en escritorio y `.fab` no se desplazan, solo funden. Curvas
    `--ease-mac` (.32,.72,0,1) y `--ease-mac-in`. Cambio de tema/modo = fundido de toda la pantalla (`data-nav="theme"`
    en `saveThemeConfig`). Ficha de tarea entra/sale deslizándose (`closeTaskDrawerAnimated` para ✕ y Atrás).
    **Pruebas**: durante una transición la página no responde (~0,45 s) → `settle(page)` de `helpers.mjs` antes de
    interactuar tras navegar o cambiar de tema.
56. **Visor en escritorio: modo «solo el plano»** (botón `#focus-toggle` con iconos `focus`/`unfocus` en la barra del
    visor, solo ≥ 901 px; tecla **F** para alternar y **Esc** para salir en modo normal). `setFocus` pone `.viewer-focus`
    en el `.shell` de esa pantalla (no en `body`: otras pantallas no se ven afectadas): la columna del menú lateral se
    anima a 0 (`grid-template-columns`, curva `--ease-mac`) y se cierra la lista de tareas (se restaura al salir); al
    terminar, `fit()` ajusta el plano al espacio nuevo. Se recuerda en `localStorage obraplan.viewerFocus`. Quedan la
    barra superior, la barra de herramientas y el chip de versión. Prueba e2e «solo el plano».
57. **Gráfico «Avance de la obra»** (hoy «Avance de tareas», nº 74) al final del Panel (`js/project/progresschart.js`, SVG propio sin librerías; guía de la skill
    dataviz: una sola escala, marcas finas, rejilla discreta, leyenda con 2 series + etiquetas directas al final, detalle
    al pasar, vista de tabla). Selector de 4 vistas (recordado en `obraplan.dashChart`): **Avance** (curva acumulada:
    total de tareas en gris discontinuo frente a cerradas en azul con área), **Pendientes** (abiertas en el tiempo,
    área), **Ritmo** (cerradas por periodo, columnas con esquinas superiores redondeadas) y **Categorías** (% cerrado por
    categoría). `progressSeries(tasks, now)`: un punto por semana (lunes) desde la primera tarea, o por mes si pasa de
    26 semanas; cierre = `completedAt` (o `updatedAt` en tareas antiguas cerradas). Colores fijos de la paleta de
    referencia (`--viz-1` #257de0 claro / #338ced oscuro, `--viz-ref` gris), no el color del tema. Se redibuja al
    cambiar el ancho (`ResizeObserver`). El proyecto de ejemplo reparte ahora `createdAt` en las últimas 6 semanas y
    `completedAt` de las cerradas, para que la curva tenga forma. Prueba e2e «gráfico de avance».
58. **Escritorio con profundidad y efectos 3D** (solo ≥ 901 px; la inclinación solo con ratón y sin «reducir movimiento»):
    `js/core/fx.js` (`startDesktopFx` en `boot`): un `pointermove` delegado inclina `.project-card, .sheet-card, .kpi,
    .home-stat` hacia el puntero (`--rx/--ry`, máx. 6°, menos en tarjetas anchas) con reflejo de luz (`::after` radial en
    `--mx/--my`, `soft-light`), se elevan y «se hunden» al pulsar (`.fx-press`). Fondo ambiental: `body::before` fijo con
    dos manchas `--grad-a/--grad-b` difuminadas (no en la pantalla de inicio). Tarjetas, carpetas, menú lateral y ficha de
    tarea de **cristal** (82–90 % opacas + `backdrop-filter` blur/saturate), radio 16 px y sombra en capas
    (`--shadow-3d`, `--shadow-3d-hi`); opción activa del menú con el degradado del tema y brillo; botones que se elevan.
    Diálogos: entran girando desde atrás con desenfoque (`modal-in-3d`) y fondo desenfocado 12 px; ficha de tarea con
    giro desde el borde. Transiciones de pantalla en escritorio con perspectiva (`vt3-*`: push/pop con `rotateY` y blur,
    zoom con desenfoque). Tarjetas del Panel y de Configuración aparecen al desplazarse con `animation-timeline: view()`
    (nativo, sin JS; en reposo se ven completas).
59. **Paneles flotantes redondeados en escritorio** (≥ 901 px; `--float-gap` 12 px, `--float-radius` 20 px,
    `--sidebar` 272 px): el **menú lateral** del proyecto es una tarjeta de cristal separada del borde (sticky, alto
    `100vh − 2·gap`, sombra `--shadow-3d-hi`), con opciones en píldora (radio 12 px), título «TAREAS» en versalitas y pie
    separado por una línea fina; en modo «solo el plano» pierde el margen. La **lista «Tareas en este plano»** del visor y la
    **ficha de tarea** también flotan (márgenes, radio, cristal); la ficha sale deslizándose fuera del hueco
    (`drawer-out-float`). Mismo radio en el menú de Configuración y la barra de herramientas del visor.
60. **Nombre e icono nuevos: PlanMark** (elegidos por el usuario; icono generado con Gemini: plano azul con casco, pin
    naranja y regla amarilla sobre baldosa azul marino). Iconos en `icons/`: `icon-512.png`, `icon-192.png`, `icon-64.png`
    (marca de la barra, favicon) recortados de su imagen (cuadrado 250–1750 px del original 2000², esquinas redondeadas
    con radio 285 px y antialias) e `icon-maskable-512.png` (icono al 80 % con borde difuminado sobre degradado azul
    `#011E4C → #0146AA` a sangre, cabe en el círculo seguro). Se quitó `icons/icon.svg`. Notificaciones con
    `icon-192.png`. Manifiesto: «PlanMark · Gestión de obra», `theme_color` #0B1530. Todo el texto visible dice PlanMark
    (títulos, marca, informes, copias `PlanMark-copia-…zip`, carpeta de Drive «PlanMark - Copia de seguridad», PDF
    exportados). **No se cambian** las claves internas (`obraplan.*` en localStorage, base IndexedDB `obraplan`, cachés
    `obraplan-vNN`, formato `obraplan-drive`): cambiarlas perdería los datos del usuario. La imagen original no está en el
    repo (pedírsela si hay que regenerar los PNG).
61. **Efectos 3D también en Android** (≤ 900 px; bloque «Android / pantallas táctiles» al final de `styles.css`): fondo
    ambiental difuminado, tarjetas translúcidas (90 %, **sin** `backdrop-filter` por rendimiento) con borde iluminado y
    sombra en capas; **inclinación al tocar** (`fx.js`: en `pointerdown` táctil sobre `.project-card, .sheet-card, .kpi,
    .home-stat` la tarjeta se hunde hacia el dedo hasta 8° con reflejo `.fx-touching`; al soltar vuelve con rebote
    `.fx-release`; si el dedo se mueve > 10 px —scroll— se suelta); menú lateral como **panel flotante** redondeado de
    cristal que entra girando desde el borde (`rotateY`), opciones en píldora; diálogos y hojas inferiores con giro y
    desenfoque (`m-modal-in`, `m-sheet-in`), ficha de tarea con giro (`m-drawer-in`); transiciones de pantalla con
    perspectiva y desenfoque (`m-vt-*`); tarjetas del Panel/Configuración que aparecen al desplazarse.
62. Fluidez al hacer scroll en Android (v62).
63. **Más profundidad en los temas oscuros** (petición del usuario con captura: las carpetas casi no se distinguían del
    fondo). Paletas oscuras: fondo más hundido y superficies más claras (Acero `#060A15`/`#17223A`, Naranja
    `#0B0806`/`#271F18`, Verde `#050D0A`/`#172821`, Sistema superficie `#202023`). `schemeVars` añade `--bg-edge` (fondo
    oscurecido 65 % hacia los bordes; en claro = `--bg`), `--card-top` (superficie +6 % de blanco) y `--card-shadow`
    (sombra fuerte con línea de luz arriba). Al final de `styles.css`: viñeta fija `body:not(.home-screen)::after`
    (z −2), tarjetas/carpetas con degradado `--card-top → --surface` y `.folder-body` como bandeja más oscura.

64. **Inicio en oscuro con la misma profundidad** (el usuario aprobó el nº 63): `schemeVars` añade `--home-a/--home-b`
    (en oscuro, el degradado del tema hundido: `grad-a` 58 % hacia `bg`, `grad-b` 62 % hacia negro; en claro = `--grad-a/-b`),
    `--home-vignette` (viñeta fija `body.home-screen::after`, transparente en claro) y `--home-card-shadow` (tarjetas de
    proyecto con línea de luz y sombra fuerte).
65. **Ocultar anotaciones por color** (👁 del visor › «Anotaciones por color»): un chip por cada color usado en el plano
    (orden de la paleta, con el número de anotaciones), tocar = ocultar/mostrar (tachado y punto hueco), «Mostrar todos»
    si hay alguno oculto. Se recuerda en el dispositivo para todos los planos (`obraplan.hiddenMarkupColors`, en `SYNCED`
    de `prefs.js`). `markup.js`: `setHiddenColors(lista)`, `colorsInUse()`; las ocultas no se dibujan ni se pueden
    seleccionar/borrar; si se dibuja con un color oculto, ese color vuelve a mostrarse (`onColorShown`). La lista se
    rehace al abrir 👁. No afecta al PDF exportado. Prueba e2e «ocultar anotaciones por color».
66. **Selector de planos propio en el visor** (el usuario no quería el selector nativo de Android a pantalla completa con
    letra grande): `#sheet-switch` ya es un **botón** (nombre + ▾ que gira) y `openSheetPicker(ctx, id, btn)` abre
    `.sheet-picker-wrap` > `.sheet-picker`: ventana de cristal (68 % de `--surface` + `backdrop-filter` 28 px) bajo el
    título, `min(380px, 100vw−16)` × `min(62vh, 560px)`, filas compactas (`.sp-item`: miniatura 40×28, nombre .86rem en
    2 líneas, globo de tareas abiertas, ✓ del actual), cabeceras de carpeta pequeñas, buscador si hay > 6 planos, el actual
    centrado al abrir. Animación tipo menú del sistema: entra con muelle desde arriba-izquierda (escala .72 + desenfoque),
    filas escalonadas, sale encogiendo; fondo apenas oscurecido. `trackOverlay` (Atrás cierra). Los elementos son enlaces
    `<a href>` (como el menú ⚙). Prueba e2e «selector de planos».
67. **Visor con el teléfono en horizontal** (captura del usuario: en horizontal la barra vertical de anotar no cabía y faltaban
    iconos). Bloque final de `styles.css`, `@media (orientation: landscape) and (max-height: 540px)`: `.tool-rail` (barra del
    visor y de anotar) pasa a una **fila abajo a la derecha** (botones 40 px, separadores verticales, ▾ girado), los
    `.flyout` se abren **hacia arriba** alineados a la derecha, `.markup-ctx` (escala, Terminar, recorte) y `.page-nav`
    arriba a la izquierda, barra superior más baja (46 px). Con > 900 px de ancho (teléfonos grandes en horizontal salen
    con el diseño de escritorio) se oculta el menú lateral del proyecto en el visor (`.shell.shell-full`). Prueba e2e
    «visor en horizontal» (880×400: ningún botón fuera de la pantalla).
68. **Avisos sin repeticiones** (captura del usuario: 4 «Ya tienes la última versión» apilados al pulsar varias veces
    «Buscar actualizaciones»). `toast()` en `ui.js` guarda los visibles en `activeToasts` por clave (por defecto
    `tipo|título|texto`; opción `key` para agrupar mensajes distintos de un mismo asunto): si ya se ve uno igual no se crea
    otro (el que está da un pequeño salto, sin alargar su tiempo); con la misma `key` y texto distinto se actualiza en su
    sitio y reinicia el tiempo. Al desaparecer se libera la clave. Los avisos con botón (`action`, p. ej. «Deshacer») no se
    agrupan salvo con `key`. «Buscar actualizaciones» usa `key: 'update-check'`. Las notificaciones del sistema ya usaban
    `tag` (se sustituyen). Prueba e2e «avisos».
69. **Solo se anota dentro de la hoja** (captura del usuario: resaltado pintado en el fondo gris, fuera del plano). Visor:
    un gesto de dibujo/borrador que **empieza fuera** de la hoja mueve el plano (como la mano) en vez de dibujar.
    `markup.js`: `start` rechaza puntos fuera de 0-1; `move`, `addVertex` y `editTo` ajustan los puntos al borde
    (`clampP`); al **mover** una anotación seleccionada, el desplazamiento se limita para que entera quede dentro. Vale
    también para el editor de fotos. Textos, recorridos y áreas ya pedían «Toca dentro del plano».
    **Desplegables de la barra en horizontal en la esquina**: `.rail-group` pasa a `position: static` (el `.flyout` se
    coloca respecto a la barra entera) → encima del extremo derecho de la barra, más compactos (colores 28 px) y con
    animación `fly-up`. Prueba e2e «no se dibuja fuera de la hoja».
70. **Buscar texto escrito dentro de los planos** (p. ej. el nombre de un equipo) y buscador sin el recuadro azul interior.
    `js/plans/plantext.js`: `sheetTextIndex(sheet)` lee el texto de la página con pdf.js (`getTextContent`) y guarda
    `[{ s, b: [x0,y0,x1,y1] }]` (0-1 de la hoja; caja calculada con `Util.transform(viewport.transform, item.transform)`, vale
    con páginas giradas) en el almacén interno `meta` (`plantext:v1:<pdfFileId>:<página>`; no va en copias ni se sincroniza,
    se rehace si falta). `fold` = sin mayúsculas ni tildes. Solo planos PDF (las imágenes no tienen texto; no hay OCR).
    **Planos**: con ≥ 2 letras en el buscador aparece «Texto dentro de los planos» (`runTextSearch`, 350 ms después de
    escribir, con avance «N de M planos» y cancelación si se sigue escribiendo): plano, carpeta, nº de coincidencias y trozos
    con la palabra marcada → `#/p/:id/plans/:sheetId?find=<texto>`. **Visor**: `?find=` o ⋮ › «Buscar texto en el plano»
    → barra `.find-bar` («texto» 1/N ˄ ˅ ✕), zoom animado (`.stage.glide`) centrado en la coincidencia y recuadros
    `.find-hit` (la actual en naranja con 3 pulsos) que se desvanecen a los 4 s; ˄ ˅ pasan de una a otra.
    Buscador: el `box-shadow` de foco de los `input` (bloque macOS) se quita dentro de `.searchbar`/`.sp-search`; la barra
    entera marca el foco (borde + halo del color del tema). Prueba e2e «buscar texto dentro de los planos PDF» (PDF generado
    con pdf-lib, página normal y girada 90°).
71. **Línea múltiple** (grupo de formas del visor, entre Línea y Flecha; no en el editor de fotos): markup
    `{ type: 'polyline', points }` de tramos rectos. Cada arrastre añade un vértice que sigue al dedo **desde el final del
    tramo anterior** (empiece donde empiece el trazo); no se guarda hasta «Terminar línea (N tramos)» en `.markup-ctx`, al
    cambiar de herramienta o al pulsar ✓ (`finishMulti`). Mientras está a medias: vértices marcados, ↶ quita el último tramo
    (`popVertex`, vale también para recorrido y área), un toque sin arrastrar no añade tramo y poner el segundo dedo
    (zoom) solo descarta el tramo en curso (`cancel`). Arreglo: `move` actualizaba siempre `points[1]`; ahora el último.
    Recortable, borrable, seleccionable y exportada a PDF (`exportplan.js`). Prueba e2e «línea múltiple».
72. **Resaltar zona** (grupo de dibujo, tras el rotulador; no en el editor de fotos): markup `{ type: 'zone', points }` =
    interior de un contorno cerrado con relleno al 35 % y borde fino (como el rotulador). Se traza en tramos encadenados
    como la línea múltiple (`CHAIN = ['polyline', 'zone']` en `markup.js`); el primer punto se dibuja grande y, si el
    último trazo termina a < 24 px de él (`nearFirst`), se ve el relleno (`snap`) y al soltar se **cierra y guarda**
    (`closeZone`). Si se pulsa «Terminar zona» sin cerrar: aviso «La zona no está cerrada» con botón «Cerrar y resaltar»
    (no guarda nada sin cerrar); al cambiar de herramienta o pulsar ✓ con una zona abierta se descarta con el mismo aviso
    y botón. ↶ quita el último tramo. Selección por dentro, borrador por el contorno, recortable, exportada a PDF.
    `recordHist` del visor llama a `syncMarkupBar` tras cerrar desde el aviso. Prueba e2e «resaltar zona».
73. **Copiar anotaciones**: botón ⧉ (`#sel-copy`) en la barra de la anotación seleccionada (pulsación larga), para
    cualquier tipo. `markup.duplicateSelected()` clona la anotación (sin id/autor/fechas), la desplaza 28 px de pantalla
    abajo-derecha (o al otro lado si se saldría de la hoja; los recortes `clip` se desplazan con ella), la guarda como
    nueva (`record add`: se deshace con ↶) y la deja **seleccionada** para arrastrarla; se puede volver a copiar.
    Arreglo: el chip de versión ya no tapa la barra de selección (`.viewer-canvas:has(#sel-bar:not(.hidden))`).
    Prueba e2e «copiar una anotación».
74. **«Avance de tareas»** en vez de «avance del proyecto/de la obra» (el usuario: terminar las tareas no significa terminar
    el proyecto): Panel (barra «Avance de tareas · N % de las tareas cerradas», gráfico «Avance de tareas»), tarjetas de
    inicio («N % tareas cerradas») y README. El gráfico marca los puntos cuando hay < 3 periodos (con una sola semana las
    líneas no se veían).
75. **Panel sin tarjetas redundantes**: las 5 tarjetas de resumen (`button.kpi-btn[data-kpi]`) **despliegan su detalle**
    en `#kpi-detail` debajo de ellas (una a la vez; ›  gira; se recuerda en `sessionStorage obraplan.dashKpi.<pid>`):
    totales → tareas por estado + «Ver todas»; abiertas → por responsable y por categoría + «Ver las abiertas»; vencidas →
    lista + «Ver todas las vencidas»; cerradas (7 días) → lista con fecha de cierre; planos → planos con más tareas abiertas
    + «Ir a Planos». Se quitaron las tarjetas sueltas «Tareas por estado», «Abiertas por responsable/categoría» y
    «Vencidas». **Avance de tareas con dos barras**: «Esta semana» (lunes–domingo: tareas que vencen esta semana o que se
    cerraron esta semana; barra naranja) y «General». Prueba e2e «panel: las tarjetas de resumen despliegan su detalle».
76. **Cristal «premium» en menús y ventanas superpuestas** (bloque final de `styles.css`): variables `--pane-bg` (62 % de
    `--surface`), `--pane-bg-strong` (74 %, diálogos), `--pane-filter` (saturate 190 % + blur 18 px), `--pane-edge` y
    `--pane-shine` (línea de luz interior). Se aplican a `.app-menu`, `.viewer-pop`, `.sheet-picker`, `.flyout`,
    `.fab-menu button`, `.modal` y, en el móvil, al menú lateral `.sidebar`. El fondo que tapaba la pantalla detrás se
    aligera (`.drawer-scrim` 22 % + blur 1,5 px, `.modal-backdrop` 28 % + blur 2 px) para que se note lo que hay debajo.
    Con `!important` porque había varias capas de estilos anteriores (nº 38, 58, 61) para los mismos elementos.
77. **Android y PC revisados para lo nuevo (nº 63-76)** (pedido del usuario: que todo se aplique en Android o PC según la
    pantalla). Todo funciona con dedo y con ratón (las pruebas e2e usan ratón). Añadido para PC: **atajos de teclado**
    en el visor (`editKeys`, se registra al final de `renderViewer` porque usa `find`): Ctrl+F buscar texto, Intro/F3 y
    Mayús+Intro siguiente/anterior, Esc cerrar la búsqueda; Ctrl+Z / Ctrl+Y (o Ctrl+Mayús+Z) deshacer/rehacer; con una
    anotación seleccionada Supr/Retroceso eliminar, Ctrl+D copiar, Esc soltar; con línea múltiple/zona/recorrido/área a
    medias Intro = Terminar y Retroceso = quitar el último tramo (no actúan si se escribe en un campo o hay un diálogo).
    Selector de planos: Esc cierra y, con ratón (`pointer: fine`), el buscador recibe el foco. Efecto al pasar el ratón
    en las tarjetas del resumen del Panel y en los resultados de texto. Diferencias que se mantienen a propósito: el
    cristal de los menús (nº 76) no se aplica al menú lateral fijo del escritorio; las barras en fila del nº 67 solo con
    poca altura en horizontal. Prueba e2e «visor con teclado (PC)». `docs/prompt-obraplan.txt` actualizado.
78. **Auditoría (v78) · arreglos rápidos**. (a) El texto de los PDF se lee **en segundo plano** al abrir Planos
    (`warmTextIndex(sheets, clave)` en `plantext.js`: una vez por sesión y proyecto —la clave incluye el nº de planos, así que
    tras subir uno se vuelve a lanzar—, de uno en uno con `requestIdleCallback`, pausas y solo con la app visible) → la
    primera búsqueda ya es inmediata. (b) Al borrar un PDF para siempre (`releasePdf`) se borra su texto guardado
    (`forgetPdfText`); `pruneOrphanText` limpia el de PDF que ya no existen (p. ej. proyectos borrados) al terminar el
    calentamiento. `db.metaDel` y `db.metaKeys(prefijo)` nuevos. (c) Texto alternativo en las imágenes de los informes de
    tareas y partes. **No hecho**: comprimir los iconos PNG (~460 KB): sin `pngquant` (instalarlo no se permitió) la
    cuantización de Pillow deja ruido visible en el degradado del icono; se dejaron como están.
79. **pdf.js 3.11.174 → 4.10.38** (auditoría: corrige la CVE-2024-4367; se mantiene `isEvalSupported: false`).
    `loadPdfJs` (`media.js`) hace `import()` del build `legacy` (navegadores algo más antiguos) desde jsDelivr y deja la
    librería en `window.pdfjsLib`; worker de módulo desde un blob (`import '…/pdf.worker.min.mjs'`). La API usada
    (`getDocument`, `render` con `transform`, `getTextContent`, `Util.transform`) no cambió. `sw.js` cachea también
    `cdn.jsdelivr.net`. Comprobado: subir PDF (normal y girado), búsqueda de texto, redibujado nítido al hacer zoom y
    exportar a PDF, sin errores ni «fake worker». **Confirmar en el teléfono** que los PDF siguen abriendo (la 1.ª vez
    descarga el lector nuevo, ~1,5 MB).
80. **Auditoría · visor dividido y estilos ordenados.** `viewer.js` (1.576 → ~1.250 líneas) reparte en módulos con límites
    claros: `js/views/viewertpl.js` (plantilla HTML del visor, `viewerHTML(...)`, y `TOOL`/`railTool`/`railGroup`),
    `js/views/sheetpicker.js` (`openSheetPicker`, `sheetLabel`), `js/plans/findtext.js` (`createFindBar(...)` → `start/next/
    close/active`) y `js/plans/viewerkeys.js` (`bindViewerKeys(...)`). La lógica de gestos, pines, anotaciones e historial sigue
    en `viewer.js` (comparte demasiado estado para separarla sin riesgo). `styles.css`: quitadas **211 declaraciones que
    nunca se aplicaban** (mismo selector, mismo `@media/@supports` y misma propiedad redefinida más abajo, sin tocar las
    repetidas dentro de la misma regla, que son respaldos tipo `100vh; 100dvh`) y los `!important` innecesarios del bloque
    de cristal y de la barra semanal (quedan 14, todos legítimos: utilidades `.hidden`/`.readonly`, impresión, «reducir
    movimiento»). **Verificación visual**: 11-13 pantallas × 4 configuraciones (móvil oscuro/claro/horizontal y PC) comparadas
    píxel a píxel antes/después (47 capturas, incluidos el menú lateral y el menú ⚙), 0 diferencias (script de capturas con fecha fija, sin animaciones ni lienzo nítido; no está
    en el repo, se rehace con `serveApp`/`loadDemo` de `helpers.mjs`). Trampa: el orden de `db.byProject('sheets')` no es
    fijo; para capturas, ordenar por nombre.
81. **Papelera también para tareas, fotos del plano, adjuntos y enlaces** (auditoría). `js/project/trashitems.js`: eliminar pone
    `trashedAt`/`trashedBy` (`trashTask`, `trashPin`, `trashPart` = solo unas fotos/archivos de un punto, como un punto
    aparte en el mismo sitio) en vez de borrar; `restoreTask/restorePin` lo quitan; `purgeTask/purgePin` borran de verdad
    (archivos y anotaciones de fotos; `purgePin` no borra un archivo que otro punto aún usa). `loadContext` separa
    `ctx.tasks`/`ctx.trashTasks` y carga `ctx.trashPins` (markups `photo/attach/link` con `trashedAt`); `ctx.trashTotal()`
    para los contadores (menú lateral, botón 🗑 de Planos). Lo de la papelera no se ve en ningún otro sitio: listas,
    visor (`loadPhotoPins`/`loadLinkPins`), inicio (`projects.js`), CSV de Ajustes y avisos (`reminders-core.js`).
    Ficha de tarea, borrado en bloque y adjuntos/enlaces: aviso con «Deshacer». **Visor**: ya no hay borrado diferido al
    salir del plano (`deferPurge`/`purgePhotoFiles` eliminados): el punto va a la papelera con su mismo id y ↶ lo recupera
    (`setPhotoPin` sobrescribe el documento sin `trashedAt`; quitar un punto = `trashPin`); en `applyHist` las fotos que
    vuelven salen de la papelera (`untrashPhotos`) y las que se quitan de un punto que sigue entran (`trashPart`).
    Pantalla Papelera con apartados «Planos», «Tareas», «Fotos y adjuntos»; caducidad de 30 días para todo
    (`purgeExpired`). Prueba e2e «papelera: tareas y fotos del plano».
82. **El responsable y el administrador pueden cambiar el ESTADO de una tarea ajena** (auditoría; el resto de campos sigue
    siendo solo de quien la creó, nº 44). App: `canChangeTaskStatus(ctx, task)` en `taskDetail.js` = permiso de escritura y
    (autor, `isAdmin(proyecto)` o `isMyTask`: el email de la persona asignada coincide con `currentUserEmail()` de
    `sync.js`). En la ficha (modo vista) salen los botones de estado (`.tv-status`) con el aviso «Como responsable /
    administrador puedes cambiar su estado y comentarla»; en la lista, «Cambiar estado» en bloque y arrastrar en el tablero
    usan esa regla (el tablero antes no comprobaba la autoría). Servidor (`server/app.js`): en una tarea ajena, si el usuario
    es admin del proyecto o `isAssignee(q, tarea, user)` (email del `members` asignado), además de comentarios se aceptan
    `status`, `completedAt` y las líneas «Estado: …» del historial. En modo local no cambia nada (todo es del usuario).
    Prueba del servidor nueva (20 en total) y prueba manual con dos cuentas reales (Ben, responsable, completó la tarea de
    Ana: el servidor guardó el estado y no el título).
83. **Inicio = solo los proyectos** (petición del usuario con captura: el resumen ya está en el Panel de cada proyecto).
    Se quitaron de `renderProjects` la sección «Resumen» (4 tarjetas) y «Requiere atención», y el enlace «Cargar proyecto
    de ejemplo» cuando ya hay proyectos (sigue en la pantalla vacía). Queda: saludo, «Proyectos» (buscador si hay > 3,
    importar, nuevo) con sus tarjetas y, debajo, el **aviso de copia de seguridad** (solo si no hay copia en 7 días: se
    mantiene a propósito porque los datos solo están en el teléfono). Prueba e2e «pantalla de inicio» actualizada.
84. **Tutoriales** (`js/core/tutorials.js`): 16 guías en pasos (`TUTORIALS`: `id`, `icon`, `title` corto, `summary` de una línea,
    `steps: [{ title, text, target? }]`): primeros pasos, organizar planos, moverte por el plano, tareas en el plano,
    dibujar y resaltar, líneas/zonas/copias, medir, fotos, enlaces y adjuntos, buscar texto, gestionar tareas, Panel,
    partes, papelera, copias de seguridad y atajos de teclado (solo PC). **Desde la v135 solo si se activa en Configuración (nº 129)**; activados, salen la primera vez que se usa cada
    función (`maybeTutorial(id)`: `route()` de `app.js` para inicio/Planos/Tareas/Panel/Partes/Papelera/Configuración ›
    Copia; el visor al abrirse —y en PC, la vez siguiente, «teclado»—, `setMode` (tarea, anotar, fotos), herramientas de
    línea múltiple/zona y de medir, seleccionar una anotación, 🔗 y la búsqueda de texto). Nunca se apilan ni tapan otra
    ventana. Ventana `.tut-wrap` > `.tut-card` de cristal (abajo en el móvil, abajo a la derecha en PC) con «Tutorial · título ·
    2/5», texto, puntos, Omitir/Anterior/Siguiente→«Entendido», casilla «No mostrar tutoriales automáticamente»; un paso con
    `target` ilumina ese elemento con `.tut-spot` (foco con sombra recortada) y la tarjeta se pasa arriba si lo taparía.
    Teclado (flechas, Intro, Esc), deslizar para pasar de paso, Atrás cierra (`trackOverlay`). Cerrar u omitir = visto
    (`obraplan.tutorialsSeen`; `obraplan.tutorialsAuto`; ambos en `SYNCED` de `prefs.js`). **Configuración › Tutoriales**
    (icono propio en `appicons.js`): lista con título, resumen y «✓ Visto / N pasos», casilla de mostrarlos solos y «Volver
    a mostrarlos todos». En navegadores automatizados (`navigator.webdriver`) no salen solos salvo que se active
    `obraplan.tutorialsAuto = '1'` (así no estorban en las pruebas). Prueba e2e «tutoriales».
85. **Contraste en los temas claros** (captura del usuario: desplegable de enlaces con letras blancas sobre cristal claro).
    Causa general: desde el cristal del nº 76 varios elementos tienen fondo claro pero seguían con el color de la barra
    (`--bar-text`, blanco en Acero/Obra claros). **Inspección automática** (script en el scratchpad, no en el repo): 4 temas en
    modo claro × móvil y PC × 18 pantallas y menús abiertos; para cada texto/icono visible calcula el contraste contra su
    fondo efectivo (componiendo capas semitransparentes; ojo: Chrome devuelve los `color-mix` como `color(srgb …)`) y lista
    los < 3:1. Arreglos: `.flyout`, `.flyout .markup-tool`, `.flyout-item` y las muestras de grosor con `var(--text)`;
    `.sidebar .sidebar-head` con `var(--text)` (nombre del proyecto en el menú lateral); `.seg-toggle button.active` (Lista /
    Tablero) con fondo `--accent` (antes texto blanco sobre `--accent-soft`); títulos e iconos tenues del cristal
    (`.pop-title`, `.action-item`, `.app-menu-title`, `.sp-folder`, descripciones del menú ⚙) más oscuros; ✓ del selector.
    En `theme.js`, en claro, `--grad` y `--home-a` empiezan en `mix(g1, g2, 55)` (los degradados de Naranja Obra y Verde
    Esmeralda arrancaban tan claros que el texto blanco de botones, opción activa y saludo del inicio no se leía).
    Resultado: de 63 avisos reales a 0 (quedan las baldosas de color de los iconos de Configuración, decorativas, y
    3 casos justo en 3:1). Regla: **texto sobre cristal/superficie → `--text`/`--muted`; sobre `--bar` → `--bar-text`;
    sobre `--accent`/`--grad` → `--on-accent`**.
86. **Visor de modelos 3D** (el usuario pidió ver modelos de Navisworks; los .nwd/.nwc son un formato cerrado de Autodesk,
    así que se eligió un visor propio de formatos abiertos que se exportan desde sus programas). Sección **Modelos 3D**
    (`#/p/:id/models`, `js/views/models.js`, icono `cube`): subir **FBX** (Navisworks: Archivo › Exportar › FBX), **IFC**
    (Revit), **GLB**/glTF de un archivo y **OBJ** (sin límite de peso desde la v208, nº 202; un .nwd/.nwc se rechaza explicando cómo exportarlo; el
    selector usa `*/*` porque Android oculta .fbx/.ifc si se filtra), renombrar, descargar, papelera (apartado «Modelos 3D»,
    `trashModel/restoreModel/purgeModel`, 30 días). Almacén nuevo **`models`** (IndexedDB **versión 6**, `SYNCED_STORES`,
    exportar/importar con `fileId` y `targetModelId` reasignados; las copias .zip/Drive lo incluyen solas por `STORES`):
    `{ id, projectId, name, format, fileId, size, thumbId, views: [{ id, name, pos, target, clip }], upZ, author }`.
    **Visor** (`js/models3d/model3d.js`, `openModelViewer({ model | blob+name, canEdit, onChange })`, capa `.m3d` a pantalla completa
    con z 58 —debajo de los diálogos— y `trackOverlay`): three.js **0.170.0** con **import map** en `index.html`
    (`three` y `three/addons/` → jsDelivr; los complementos importan «three»), cargado con `import()` solo al abrir un modelo;
    IFC con **web-ifc 0.0.77** (`IFC_BASE` en jsDelivr, wasm de un hilo: GitHub Pages no tiene `crossOriginIsolated`).
    El IFC se convierte en **pocas mallas** (juntadas por tipo IFC y color) con tramos de índices por elemento
    (`ranges`, `ifcIdAt` con búsqueda binaria; ocultar = rehacer el índice, `rebuildIfcBucket`); espacios y huecos ocultos
    al empezar. OrbitControls (1 dedo gira, 2 dedos mueven/zoom, `zoomToCursor`), render **bajo demanda**, near/far según la
    distancia. Toque = seleccionar (resalte naranja; panel con nombre, tipo, tamaño, material y, en IFC, atributos y
    *property sets* del elemento y de su tipo —la API de web-ifc los da por separado—; Centrar, Ocultar, Aislar, Mostrar
    todo); doble toque = centrar el giro en ese punto. Barra `.m3d-rail`: Ajustar (F), Vistas (3D, planta, 4 alzados,
    **vistas guardadas** con cámara y corte, **eje vertical Y/Z** guardado en el modelo), Capas (IFC por tipo con nombres
    en español `IFC_NAMES`; otros formatos, los hijos del primer nivel con nombre original `userData.name`), **Plano de
    corte** (planta / alzado X / Z, barra, ver el otro lado; `renderer.clippingPlanes`; la selección ignora lo cortado).
    Miniatura 480×300 al abrirlo la 1.ª vez (render aparte en 16:10). En horizontal la barra va abajo a la derecha; en PC
    el panel de propiedades a la derecha, Esc cierra menú/selección/visor. **Enlaces**: el enlace del plano (🔗) permite
    elegir un modelo 3D (`targetModelId`, punto morado con cubo; `openLinkTarget` en `linkpins.js`); un FBX/IFC/GLB adjunto
    en el plano tiene «Ver en 3D». Tutoriales `modelos3d` y `modelos3d-visor`. Pruebas: `tests/e2e/model3d.test.mjs`
    (GLB generado en la prueba + `tests/e2e/fixtures/muro.ifc` con muro, losa y Pset); `helpers.mjs` sirve
    `/npm/(three|web-ifc)@x/<ruta>` desde `node_modules`. Trampa: con el contexto WebGL perdido (al cerrar) `render` no debe
    dibujar (three lanza «reading 'trim'» al compilar). **Pendiente de probar con un FBX real de Navisworks** en el teléfono
    (tamaño, memoria y orientación). Mediciones: hechas en el nº 87; ideas que siguen en «Pendiente / ideas».
87. **Casa de ejemplo 3D y mediciones al estilo Navisworks** (encargo del usuario programado para la 1:01 pm de Perú; el usuario
    tiene Navisworks Freedom, que no exporta, y el .nwc no lo abre ni el Freedom: se le propuso pedir FBX/IFC a quien lo
    genera o, más adelante, convertir con Autodesk Platform Services + un servidor propio).
    **Casa** (`js/models3d/samplehouse.js`, sin dependencias ni DOM): vivienda de 2 plantas 10 × 8 m generada por código →
    `houseIfc()` (IFC4 con proyecto, parcela, edificio, 4 plantas, 62 elementos: cimentación, muros con huecos reales
    `IfcOpeningElement`, forjado con hueco de escalera, cubierta a dos aguas, hastiales, escalera, barandilla, 7 puertas,
    14 ventanas con marco y vidrio, muebles, unidad de conductos, conducto, difusores, unidad exterior y tuberías; colores con
    `IFCSURFACESTYLESHADING`, materiales, *property sets* y cantidades en español; textos no ASCII codificados `\X2\…\X0\`)
    y `houseGlb()` (mismo modelo, Y arriba, muros troceados alrededor de los huecos con `carve`, nodos por grupo y
    propiedades en `extras`). Prisma genérico (polígono convexo en u-v extruido) y cilindros. **Desde la v97 la casa ya no está en
    la app** (nº 91): el ejemplo es Snowdon Towers y la casa solo vive en `tests/e2e/fixtures/samplehouse.mjs`. Medidas conocidas (las usan las pruebas): hueco de V-01 1,50 × 1,20,
    conducto ↔ forjado 0,10, sofá ↔ muro sur 0,35, esquina SE (10, 0, 0).
    **Mediciones** (`js/models3d/measure3d.js`, botón de regla en `.m3d-rail`, tecla **M**): punto a punto, varios puntos (desde un
    origen), acumulado, ángulo, área (Newell; tocar cerca del primer punto cierra), **distancia mínima entre dos objetos**
    (`meshDistance`: triángulos en coordenadas del mundo, cota inicial por muestreo, barrido ordenado por X con poda por
    cajas, triángulo-triángulo exacto —Ericson: punto-triángulo, segmento-segmento y cortes—, cede el hilo; 0 = interferencia,
    p. ej. el conducto atraviesa el tabique) y coordenadas. **Imán** a vértices del triángulo tocado y a **aristas reales**
    (`featureEdgesLocal` en `model3d.js`: una arista compartida con un triángulo coplanario es una diagonal y no cuenta; caché
    por triángulo; > 80 000 triángulos → todas), punto de arista corregido con el rayo de la vista. **Bloqueos** X/Y/Z,
    ⟂ y ∥ a la superficie del primer punto. ΔX/ΔY/ΔZ (texto y líneas de colores), unidades de presentación (m, cm, mm, ft,
    in; `obraplan.m3dUnit`) y, en formatos sin unidad, «Modelo en» (`model.unit`). Coordenadas «de obra» (X, Y en planta,
    Z arriba; en IFC las del archivo original deshaciendo `GetCoordinationMatrix`). Cotas en una capa **SVG** (`.m3d-svg`)
    redibujada tras cada render (`afterRender`), etiquetas dentro de la pantalla. **Dedo**: toque = punto; mantener 380 ms
    = retícula 80 px por encima del dedo + **lupa** 2,5× (copia del lienzo justo después de dibujar; `controls.enabled =
    false` mientras tanto; al soltar se coloca). **Ratón**: imán y línea de vista previa al pasar. Teclado: 1–7 herramienta,
    X/Y/Z/P/L bloqueos, S imán, Intro terminar, Retroceso quitar punto, Supr borrar todo, Esc cancelar/salir. Las vistas
    guardadas incluyen las mediciones (`measures`, en coordenadas del modelo). En IFC se muestra también el **Material**.
    Tutorial `medir3d`. Pruebas: `tests/e2e/measure3d.test.mjs` (coordenadas, 1,500 m y ΔX/ΔY/ΔZ, cm, área 1,8 m², 90°,
    retícula con CDP táctil, bloqueo Z 1,20, distancias mínimas 0,10 y 0,35, vistas con cotas, teclado y la casa en GLB);
    `_debug.screenOf/look` del visor sirven para tocar puntos conocidos. Trampa de las pruebas: tocar una esquina de un hueco
    con un pequeño desvío hacia dentro engancha el marco de la ventana (está retranqueado), no el muro.
88. **Calidad de imagen del visor 3D** (pedido del usuario: que la mayoría de teléfonos puedan ver el 3D y los de gama alta con
    más detalle). Vistas › «Calidad de imagen» con **Básico / Medio / Alto** y casilla **Automática** (por defecto). `QUALITY` en
    `model3d.js`: básico = resolución 1×, materiales Lambert en lugar de PBR/Phong (`cheapMaterials`, guarda los originales en
    `userData.origMat`) y resolución 0,6× **mientras se mueve** (eventos `start/end` de OrbitControls); medio = hasta 1,5× y
    suavizado; alto = resolución nativa hasta 3×, **sombras** (sol direccional con cámara de sombras ajustada a la caja del
    modelo, mapa 2048–4096, el vidrio no da sombra) y **aristas** (`EdgesGeometry` 28°, hijas de cada malla, no se tocan
    ni se miden; en IFC se rehacen al ocultar elementos; > 1,5 M triángulos → sin aristas con aviso) y filtrado anisótropo
    de texturas. `autoQuality(gpu)`: `navigator.deviceMemory` ≤ 3 GB o ≤ 4 núcleos → básico, ≥ 8 GB y ≥ 8 núcleos → alto,
    si no medio; gráficas de entrada conocidas (Mali antiguas, Adreno 3xx–61x, PowerVR antiguas, por
    `WEBGL_debug_renderer_info`) → básico. Se guarda **por dispositivo** (`obraplan.m3dQuality`, no se sincroniza). El
    suavizado (MSAA) solo se puede fijar al crear el lienzo: se aplica según la calidad al abrir el modelo (aviso en el menú).
    `_debug.quality()` para las pruebas; prueba e2e «calidad de imagen» en `measure3d.test.mjs`.
89. **Modelos pesados y comprimidos** (el usuario pidió probar con un modelo grande de la web, ≤ 500 MB). Modelo de prueba:
    **Snowdon Towers** (proyecto de ejemplo de Autodesk Revit 2026, arquitectura, IFC2X3) de
    `github.com/nrhodes1/Tally-viewer` → `sample/snowdon-towers.ifc.gz` (30 MB; 149 MB sin comprimir; 6.023 elementos con
    geometría, 2,4 M triángulos; se junta en 171 mallas). URL directa que sí se descarga desde el contenedor:
    `raw.githubusercontent.com/nrhodes1/Tally-viewer/a5b194ed972abd6f327e91a30246004c911ae70f/sample/snowdon-towers.ifc.gz`
    (github.com y la mayoría de webs dan 403 por el proxy; `git clone --filter=blob:none` de GitHub sí funciona). **No está en
    el repo** (pesa demasiado). Otros IFC medianos: `youshengCode/IfcSampleFiles` (castillo 49 MB, Revit MEP 29 MB) y
    `opensourceBIM/ifc-files` (HHS Office MEP 40 MB). Medido en el contenedor (CPU, render por software): abre en ~6 s.
    **Memoria**: (1) la geometría IFC se acumula en `grow()` (Float32Array/Uint32Array que crecen por bloques) en vez de
    listas de JS → pico del proceso 1,5 GB → ~1,0 GB; (2) `extractIfcProps` lee en segundo plano (cediendo el hilo) todos los
    atributos, materiales (simple, capas, listas, constituyentes, perfiles) y *property sets*/cantidades (también los del
    tipo, por `IfcRelDefinesByType`) recorriendo las relaciones una vez; después `CloseModel` y `releaseIfcApi()` sueltan el
    lector web-ifc (su memoria wasm, ~285 MB aquí, no se puede reducir, solo liberar) → con el modelo abierto 855 → 460 MB.
    Mientras se extrae, el panel usa el lector en vivo (`liveIfcInfo`, contador `ifc.busy` para no cerrarlo a mitad). El
    siguiente IFC vuelve a cargar el lector. **Comprimidos**: `.gz` (p. ej. `.ifc.gz`), `.zip` con un modelo dentro y
    `.ifczip` de Revit; `packOf/zipEntries/zipModel/unpackModel` en `model3d.js` (directorio central del zip, `deflate-raw` o
    sin comprimir; `DecompressionStream`). Se guardan **comprimidos** (`model.pack`) y se descomprimen al abrir; un adjunto
    `.ifc.gz` del plano también abre «Ver en 3D». Prueba e2e «modelos 3D comprimidos» (gzip y zip generados en la prueba) y
    la de propiedades IFC espera a que el lector se haya cerrado. En calidad alta, 2,4 M triángulos superan el límite de
    aristas (1,5 M): se avisa y se dibuja sin ellas; las sombras sí se activan (en el contenedor, con render por software,
    la calidad alta de este modelo es lentísima: no es representativo de un teléfono con GPU).
90. **Arreglo: «Cannot read properties of undefined (reading 'subarray')» al tocar o medir en un IFC** (informe de errores
    copiado por el usuario de ⚙ › Diagnóstico, v95, con Snowdon Towers). Revit exporta piezas de geometría **sin
    triángulos** (37 muros en ese modelo; p. ej. un perfil 0 × 0); si esa pieza tenía un color propio, su grupo de malla
    quedaba vacío y no se creaba, pero el elemento seguía apuntando a él → `buildHighlight` (seleccionar, distancia
    mínima) fallaba. `parseIfc` ya no guarda piezas con 0 índices y, por seguridad, filtra las partes sin malla. El IFC de
    prueba `tests/e2e/fixtures/muro.ifc` lleva ahora una pieza vacía con color propio (la prueba fallaba sin el arreglo).
    Verificado: los 6.023 elementos de Snowdon Towers se seleccionan sin errores.
91. **El modelo de ejemplo es Snowdon Towers; se quitó la casa** (petición del usuario: «solo las torres»). `SAMPLE` y
    `addSampleModel` en `views/models.js`: el botón «Probar con el modelo de ejemplo» (pantalla vacía de Modelos 3D) o
    «Añadir el modelo de ejemplo (Snowdon Towers, 30 MB)» (si no hay ninguno con `sample: true`) **descarga** el `.ifc.gz` de
    `raw.githubusercontent.com/nrhodes1/Tally-viewer/<commit>/sample/snowdon-towers.ifc.gz` (permite CORS; ~30 MB, avance
    en `progressToast`, sin conexión avisa) y lo guarda comprimido como «Snowdon Towers (ejemplo)» (`pack: 'gz'`). No va
    dentro de la app ni del repo (30 MB; Autodesk). Si ese repositorio desapareciera, el botón daría error: habría que
    cambiar `SAMPLE.url`. El proyecto de ejemplo **ya no trae modelo 3D** (la descarga solo se hace cuando se pide).
    La casa (`samplehouse.js`) se movió a `tests/e2e/fixtures/samplehouse.mjs`: las pruebas de mediciones la suben como un
    archivo más («Casa (IFC).ifc», «Casa (GLB).glb»). **Limpieza**: las casas de ejemplo que ya estaban en el teléfono
    (`sample: true` y nombre «Casa de ejemplo…», `isOldSampleHouse`) no se muestran (`loadContext` las separa en
    `ctx.oldSamples`) y se borran con su archivo al abrir el proyecto (`purgeModel`, en segundo plano). Prueba e2e «modelo
    de ejemplo» (descarga simulada con el IFC de prueba comprimido y limpieza de una casa antigua). Comprobado con la descarga
    real: 28,8 MB, abre con sus 6.023 elementos.
92. **Revisión en PC de lo último (v94–v97)** (pedido del usuario). Comprobado con ratón y teclado a 1440×900: pantalla
    vacía de Modelos 3D con el botón del ejemplo, descarga real de Snowdon Towers con barra de avance, tarjeta «comprimido»,
    menú de Vistas con la calidad de imagen (cabe sin desplazar), mediciones con imán al pasar el ratón y ΔX/ΔY/ΔZ, atajos
    M/Esc; sin errores. Arreglos: (1) la fila de herramientas de medición se desliza en el móvil, pero con ratón no había
    forma cómoda → en `pointer: fine` se reparte en varias líneas; (2) **encuadre**: `viewFrom` partía de la esfera
    envolvente (en edificios alargados el modelo quedaba pequeño, ~70 % en el móvil y menos en PC) → ahora ajusta la
    distancia en 4 pasos hasta que una muestra de ~6.000 vértices visibles (`fitSample`; las esquinas de la caja sobraban
    mucho porque un edificio no es un bloque) ocupa ~80 % de la pantalla. `_debug.bbox()` para depurar.
93. **Descarga del ejemplo bloqueada** (informe del usuario desde la **vista previa de Claude** en la app de escritorio de
    Windows: «TypeError: Failed to fetch» en `addSampleModel`). La vista previa no deja conectar con otras webs
    (`raw.githubusercontent.com`); en GitHub Pages sí funciona (probado con la descarga real). Ahora, si la descarga falla por
    red (`TypeError`), **no se registra como error** de la app y sale el diálogo «No se pudo descargar el ejemplo»
    (`sampleFailedDialog`): explica la causa (en la vista previa lo dice expresamente, por `location.hostname`), enlace
    «Descargar el archivo», «Copiar el enlace» y «Subir el archivo descargado» (abre la subida). Un `snowdon-towers.ifc.gz`
    subido a mano con el tamaño exacto cuenta como el ejemplo (`sample: true`). Prueba e2e con la descarga abortada.
94. **IFC en la vista previa de Claude** (informe del usuario con captura, v99: «Aborted(both async and sync fetching of the
    wasm failed)» y «Algo ha fallado» al abrir Snowdon Towers subido a mano). La vista previa deja cargar los scripts de
    jsDelivr pero no la descarga del `.wasm`. Arreglo (v100): el wasm de web-ifc va **con la app** en
    `vendor/web-ifc/web-ifc.wasm` (copia de `node_modules/web-ifc`, 1,3 MB; **al cambiar la versión de web-ifc, copiarlo de
    nuevo**; no está en `SHELL`, el SW lo guarda al usarlo). `loadIfcApi` (`model3d.js`) prueba `IFC_WASM_LOCAL` y, si falla,
    el del CDN; si tampoco, lanza `LibLoadError` (`libLoad: true`): **no se registra como error** y el visor muestra
    `libLoadMessage(...)` (en la vista previa: ábrelo en GitHub Pages, GLB/FBX/OBJ sí se ven; sin conexión; o comprobar la
    conexión). Lo mismo si falla three.js. `.wasm` → `application/wasm` en `server/app.js` y `helpers.mjs`. Prueba e2e
    «lector IFC» (wasm del CDN bloqueado → abre con el propio; todo bloqueado → mensaje sin errores). Falta confirmar que la
    vista previa deja cargar el wasm propio (se publica en `files` del artefacto).
95. **Visor 3D: ratón como Navisworks y panel de propiedades lateral** (petición del usuario). **Ratón** (navegación propia en
    `model3d.js`, bloque «Ratón al estilo Navisworks»; `controls.mouseButtons` = null, así OrbitControls solo maneja el táctil):
    **rueda** = acercar/alejar escalando cámara y `target` alrededor de un punto (factor 0,85 por paso; nunca se atasca al
    llegar al objetivo) —el **punto de giro** si hay uno, si no el punto del modelo bajo el cursor (se busca una vez por tanda
    de rueda)—; la rueda se intercepta en `.m3d-stage` en captura para que no llegue a OrbitControls; **botón central** = mover
    (el punto agarrado sigue al cursor, `panDepth`), **Mayús + central** o **arrastrar con el izquierdo** = girar alrededor del
    punto de giro (`orbitBy`: guiñada en Y del mundo + cabeceo con tope en la vertical, rota posición y orientación; después
    `syncTarget` deja el `target` en la línea de vista), botón derecho = mover, **doble clic central** = ajustar. **Clic** en un
    elemento (ratón) lo elige y fija `pivot` = punto tocado (otro clic en el mismo elemento cambia el punto, no lo deselecciona);
    `select(null)` (clic en el vacío, Esc, «Quitar selección») lo quita. Esfera verde (`pivotMark`, `renderOrder` 999, sin
    profundidad) mientras se gira. Eventos `start/end` de los controles a mano (calidad básica baja resolución al moverse).
    El táctil no cambia (1 dedo gira, 2 mueven/zoom, doble toque centra). **Panel de propiedades** (`.m3d-info` es un
    `<aside>` con `.m3d-dock-head` + `.m3d-info-body`): botón `data-act=panel` de la barra (icono `sidepanel`, tecla **I**),
    encendido por defecto, `localStorage obraplan.m3dPanel` ('0' = apagado: al elegir solo se resalta). Encendido →
    `.m3d.docked`: columna de la rejilla de `.m3d` a la derecha (`--dock-w`, 360 px; en PC se ensancha arrastrando
    `.m3d-dock-grip`, 260–640 px, `obraplan.m3dDockW`; en horizontal en el móvil `min(300px, 42vw)`) con «Haz clic en un
    elemento…» si no hay selección; en el **móvil en vertical** va abajo (40 % del alto) y solo con un elemento elegido
    (`.has-sel`). Las capas flotantes se apartan con `--dock-r`/`--dock-b` (barra, menús, pista, panel de medir).
    Prueba e2e «visor 3D en PC» (`newPhone(browser, { desktop: true })` = 1440×900 con ratón).
96. **Ctrl + Mayús + botón central = elegir el punto de giro** (el usuario recordaba «Ctrl + una tecla del ratón» de
    Navisworks; según la ayuda de Autodesk «Mouse Wheel and Middle Button Navigation», Mayús + central gira alrededor del
    punto de giro y **Ctrl + Mayús + central**, arrastrando hasta un punto del modelo, lo mueve allí). `startPivotPick` en
    `model3d.js` (también vale solo Ctrl + central): cursor en cruz, la esfera verde sigue al modelo bajo el cursor (una
    búsqueda por fotograma) y al soltar ese punto es `pivot` **sin elegir el elemento**; soltar en el vacío avisa. Se ve
    700 ms en su sitio. **Esc**: primero quita la selección, luego el punto de giro y después cierra el visor (antes, con un
    punto de giro sin selección, Esc cerraba). `api.pivot/clearPivot`. Prueba e2e «visor 3D en PC» ampliada.
97. **Panel de propiedades del 3D en el móvil = 1/4 del visor** (captura del usuario: ocupaba demasiado). En vertical,
    `--dock-h: max(25%, 150px)` (fila de la rejilla y `--dock-b`); compacto: sin el título «Propiedades» (queda el ✕ en la
    esquina), nombre del elemento en una línea con la categoría al lado, propiedades a .78rem con su propio scroll y los
    botones en una fila que se desliza. Comprobación en la prueba e2e de modelos 3D (proporción 0,25 y scroll interno).
98. **Barra del visor de planos abajo a la derecha** (captura del usuario: el botón ▴ de la barra plegada quedaba a media
    pantalla). `#view-rail` ya no se centra en vertical: va anclada abajo (`bottom` 12 px, como el chip de versión), así que
    plegada queda solo el botón en la esquina y, al desplegarla, las herramientas crecen **hacia arriba** con animación
    `rail-up` (en horizontal, la fila crece hacia la izquierda, `rail-left`). Solo el visor; la barra de anotar
    (`.markup-rail`) no cambia. Los desplegables (enlaces) siguen abriéndose a la izquierda del botón.
99. **En el teléfono la barra del visor se abre plegada** (petición del usuario). `renderViewer`: si `isPhone`
    (`pointer: coarse` y lado menor de `screen` < 600 px) la barra empieza plegada **cada vez** que se abre un plano (no se
    guarda); en PC y tableta se recuerda como se dejó (`obraplan.railCollapsed`). `obraplan.railPhoneOpen = '1'` la deja
    abierta en el teléfono: **lo pone `newPhone` de `helpers.mjs`** (las pruebas tocan las herramientas directamente); para
    probar el comportamiento real, poner '0' (prueba e2e «barra del visor» en `app.test.mjs`).
100. **Plano de corte desde una cara** (petición del usuario, PC y Android). En el menú de corte, botón **Cara** (cuarto del
    selector; con un corte de cara, también «◎ Elegir otra cara»): cierra el menú, cursor en cruz y aviso «Toca/Haz clic en
    una cara…» con Cancelar (Esc también cancela, antes que quitar selección/punto de giro). El siguiente toque/clic sin
    arrastrar (`endPointer` → `pickFace`, antes que medir) toma la normal de la cara en el mundo (`face.normal` +
    `transformDirection`), la orienta hacia la cámara y guarda `clip = { axis: 'face', n, value }`: el plano queda un pelo por
    delante de la cara, se quita lo que hay delante (lado de la cámara) y se reabre el menú; la barra lo desplaza en paralelo
    a lo largo de la extensión del modelo en esa dirección (`spanOn(n)`: las 8 esquinas de la caja proyectadas; también la
    usan ya los cortes en planta/alzado). Las vistas guardadas guardan `n` con el corte. Pruebas e2e «plano de corte desde
    una cara» en teléfono (toque) y PC (clic, con Esc).
101. **Visor 3D en el teléfono: barra como la de los planos** (captura del usuario). Si `isPhone` (igual que en el visor de
    planos) `.m3d.phone`: la barra `.m3d-rail` (herramientas dentro de `.m3d-rail-tools` + botón `data-act=rail-toggle`, solo
    visible en el teléfono) va **abajo a la derecha**, empieza **siempre plegada** (salvo `obraplan.railPhoneOpen = '1'`, que
    pone `newPhone` en las pruebas) y se despliega hacia arriba (`rail-up`; en horizontal hacia la izquierda). Se coloca
    al lado del panel de detalles y del de medir (nº 102; antes encima, con `--dock-b`/`--meas-h`). En vertical los
    menús (Vistas, Capas, Corte) se abren desde abajo, junto a la barra. En PC no cambia. Prueba e2e «visor 3D en el teléfono».
102. **Visor 3D en el teléfono (vertical): detalles a la izquierda y barra en la esquina** (captura del usuario, encargo
    programado para las 6:01 PM de Perú). El panel de detalles (`.m3d.phone.docked .m3d-info`) deja libres 76 px a la derecha y
    la barra `.m3d-rail` queda siempre abajo a la derecha (bottom 12 px), al lado del panel y no encima; al desplegarse crece
    hacia arriba. El panel de medir también ocupa solo la parte izquierda (`left 10px; right 76px`) y los menús se abren desde
    abajo junto a la barra; se quitó `--meas-h`. Prueba e2e «visor 3D en el teléfono» ajustada (no se solapan en horizontal).
103. **Botones del panel de detalles del 3D completos en el teléfono** (captura del usuario: «Quitar selección» quedaba cortado).
    En vertical, Centrar / Ocultar / Aislar / Quitar (y «Todo» si hay ocultos) van en una fila con el mismo ancho (`flex: 1 1 0`),
    letra .74rem y etiquetas cortas (`.lbl-short`; en PC y horizontal se ven las largas, `.lbl-long`; `aria-label` con el
    texto completo). La prueba «visor 3D en el teléfono» comprueba que ninguno se corta.
104. **Sin botón «Quitar selección» en el panel de detalles del 3D** (petición del usuario, PC y Android): el ✕ de arriba del
    panel (`.m3d-info-x`) cierra los detalles del elemento (`data-info="close"` → `select(null)`) mientras hay uno elegido;
    sin selección (estado vacío en PC) sigue apagando el panel (`panel-off`). Quedan Centrar / Ocultar / Aislar (y Todo).
105. **Inicio en los temas claros: fondo blanco y tarjetas con el color del tema** (petición del usuario, PC y Android). Bloque
    final de `styles.css` (nº 105), solo en claro: `html[data-theme="light"]` y, con «Como el sistema», `@media
    (prefers-color-scheme: light) html:not([data-theme="dark"])` (mismas reglas dos veces). Página y `html` en blanco sin viñeta;
    textos con `--text`/`--muted`; tarjetas de proyecto, aviso de copia y pantalla vacía con degradado suave del tema
    (`--grad-a` 14 % → `--grad-b` 24 % sobre blanco), borde y sombra teñidos; botón principal y `.fab` vuelven al degradado del
    tema; botón de importar y buscador teñidos. En oscuro no cambia nada (sigue el degradado hundido del nº 64).
106. **Vista previa en la Papelera** (petición del usuario, PC y Android). `js/project/trashpreview.js` → `openTrashPreview(ctx, item,
    { onRestore, onPurge })`: ventana con el contenido de lo eliminado y, abajo, quién y cuándo lo eliminó, los días que le quedan
    y **Restaurar** / **Eliminar definitivamente** (los mismos pasos que en la lista, con confirmación). Se abre tocando la
    miniatura (con un ojo encima), el nombre o el botón **Ver** de cada elemento (los seguidores, solo con «Ver»). Por tipo
    (`entry.preview` en `views/trash.js`): planos y documentos → imagen con zoom de cada página (‹ 1 / N ›, deslizar); fotos del
    plano → las fotos con zoom; tarea → estado, responsable, categoría, vencimiento, plano, autor, descripción, lista y fotos;
    adjuntos → imágenes con zoom, videos, «Ver en 3D» o «Abrir»; enlace → plano o modelo destino con su miniatura; modelo 3D →
    miniatura y «Ver el modelo en 3D» (visor sin edición). Pruebas e2e «papelera: vista previa…» en teléfono y PC.
107. **Inicio en los temas oscuros: fondo negro y tarjetas con el color del tema** (petición del usuario, PC y Android; la misma
    idea que el nº 105 en claro y sustituye en el inicio al degradado hundido del nº 64). Bloque final de `styles.css`
    (nº 107): `html[data-theme="dark"]` y `@media (prefers-color-scheme: dark) html:not([data-theme="light"])`. Página negra
    (#000) sin viñeta; tarjetas de proyecto, aviso de copia y pantalla vacía con degradado oscuro del tema (`--grad-a` 30 % →
    `--grad-b` 42 % sobre casi negro), borde teñido y brillo de color debajo; botones principal y `.fab` con el degradado del
    tema; importar y buscador teñidos.
108. **Sin «ventana fantasma» al abrir un proyecto en PC** (vídeo del usuario). En escritorio el menú lateral (`.sidebar`) y la
    barra superior tienen `view-transition-name` propios; al pasar del inicio (sin menú lateral) a un proyecto, el menú entraba
    como capa aparte y se veía un instante nítido/borroso encima del inicio antes del zoom. En las transiciones `zoom-in` y
    `zoom-out` se les quita el nombre (`html[data-nav="zoom-…"] .sidebar` y, en ≥ 901 px, `.topbar`): toda la pantalla
    hace el zoom junta. Comprobado con capturas a 1/10 de velocidad (CDP `Animation.setPlaybackRate`).
109. **Auditoría general (v115)** (pedido del usuario: simplificar sin perder calidad). **CSS** (`styles.css` 201 → 194 KB): fuera
    22 clases de funciones que ya no existen (resumen y «Requiere atención» del inicio antiguo, `home-stat`, `breadcrumb`,
    `folder-grid`, `lightbox-img`, `photo-btn`, `app-menu-ico`, `toast-progress`…; también en `TILT_SELECTOR` de `fx.js`),
    3 declaraciones siempre pisadas por una regla posterior idéntica, y los estilos antiguos del inicio (degradado, textos
    blancos, botones invertidos, viñeta del nº 46/49/64) que los bloques nº 105/107 sustituyen en todos los modos; con ellos,
    las variables `--home-a/-b/-vignette/-card-shadow` de `theme.js`. Depurador propio (script en el scratchpad, edita el texto
    por posiciones; respeta `!important` y respaldos `dvh`/`color-mix`). **Verificación**: 60 capturas deterministas (12 pantallas
    × móvil oscuro/claro, horizontal, PC claro/oscuro, reloj fijo, sin animaciones) antes/después: 0 diferencias. **JS**: fuera
    exportaciones sin uso (`$`, `$$`, `hasAppIcon`, `getTemplate`, `MEASURE_TYPES`, `isTrashed`); `fmtSize` en `ui.js` sustituye
    4 copias de `mb()`; `drivebackup.js` usa el `snapshot` de `devicebackup.js` (era una copia idéntica); `sheetLabel` solo en
    `views/sheetpicker.js`. **`js/models3d/modelload.js`** (nuevo, ~450 líneas sacadas de `model3d.js`, que queda en ~1.680): formatos,
    comprimidos, carga de three.js/web-ifc, lectura de IFC y de los demás formatos; `views/models.js`, `linkpins.js` y
    `trashpreview.js` importan de ahí los ayudantes de formato. **Servidor**: entrega `vendor/` (el wasm de IFC, nº 94; antes caía
    al CDN) y el `Dockerfile` lo copia; prueba nueva en `api.test.js` (falla sin el arreglo). **Repo**: quitados 3 archivos
    `.whl` de Python (7,3 MB) que se subieron por error; `*.whl` en `.gitignore`. Revisado sin cambios: sin `console.log`,
    `debugger` ni TODO; la caché de direcciones de archivos (`fileUrl`) se libera al borrar.
110. **Preparación del demo para Play Store (punto 3 de la lista acordada con el usuario).** (a) **Librerías dentro de la app**
    en `vendor/` (`npm run vendor` = `scripts/vendor.mjs` las copia de `node_modules`: pdf.js 4.10.38 legacy, pdf-lib 1.17.1,
    three.js 0.170.0 `three.module.min.js` + OrbitControls/GLTF/FBX/OBJ y lo que importan, web-ifc 0.0.77 script + wasm, con sus
    licencias). Ya no se usa ningún CDN: import map de `index.html` a `./vendor/three/…`, `PDFJS_BASE`/`PDFLIB_URL`/`IFC_BASE`
    relativos al módulo, worker de pdf.js del mismo origen (sin blob), `sw.js` solo guarda el propio origen. pdf.js y pdf-lib van
    en `STATIC_SHELL` (`scripts/project.mjs`: se precargan, funcionan sin conexión desde el primer día); three.js y web-ifc
    (5,7 MB el script) se guardan al usarlos. **Al cambiar la versión de una librería: `npm install` + `npm run vendor`.**
    `helpers.mjs` ya no sirve los CDN: los **bloquea** (si la app pidiera uno, las pruebas fallarían). (b) **Modelo de ejemplo
    propio**: la vivienda vuelve a la app (`js/models3d/samplehouse.js`; `tests/e2e/fixtures/samplehouse.mjs` la reexporta) y
    `addSampleModel` la genera en el teléfono como «Vivienda de ejemplo» (IFC, `sample: true`), sin descargas. Snowdon Towers
    (Autodesk, nº 91/93) ya no se ofrece por licencia; quien lo descargó lo conserva. Las «Casa de ejemplo…» antiguas se siguen
    borrando (`isOldSampleHouse`). (c) **⚙ › Novedades** (`js/core/changelog.js` `CHANGES` + `views/feedback.js` `renderNews`): cambios
    de cada versión con «✓ Funciona / ✗ No funciona» (`obraplan.feedbackMarks`, por dispositivo), comentario y envío.
    **`npm run check` exige que la primera entrada de `CHANGES` sea la versión actual**: en cada versión, añadir arriba lo que
    cambió para el usuario (ids estables). Tras actualizar sale una vez el aviso «PlanMark se actualizó a la versión N» con
    «Ver novedades» (`announceNews` en `app.js`, `unseenNews(hasData)`, `obraplan.newsSeen`; en la 1.ª instalación no).
    (d) **⚙ › Enviar comentarios** (`renderFeedback`): Algo falla / Una idea / Me gusta + texto + informe técnico opcional
    (`deviceInfo` de `diagnostics.js` + `ObraErrors.report`). Envío con `sendText`: «Compartir…» (`navigator.share`: WhatsApp,
    Gmail…; solo si existe), «Correo» (`mailto:` a `FEEDBACK_EMAIL`, vacío = elige quien envía; cuerpo recortado a 1.800
    caracteres) o «Copiar». Iconos `novedades` y `comentarios` en `appicons.js`. (e) **Bienvenida** la primera vez sin proyectos
    (`welcome` en `views/projects.js`, `obraplan.welcomed`; en pruebas solo con `obraplan.welcomeAuto = '1'`): qué es, sin
    conexión, datos en el dispositivo y copias; «Ver un proyecto de ejemplo», «Crear mi primer proyecto», «Tengo una copia».
    (f) **Modo local sin restos del servidor**: revisados Equipo, Ajustes, Partes y Tareas (limpios); Google Drive sin ID se
    anuncia como «Próximamente» (sin hablar de OAuth) y los textos de Configuración ya no prometen Drive. Pruebas e2e
    `tests/e2e/feedback.test.mjs` (bienvenida, novedades con `navigator.share` simulado, comentarios en PC, aviso tras
    actualizar, descarga en PDF con pdf-lib y lectura con pdf.js sin red) y la del modelo de ejemplo comprueba que no se pide nada
    fuera de la app. `vendor.mjs` pasa a `\uXXXX` los caracteres de control y U+FFFD sueltos dentro de cadenas de pdf.js y
    pdf-lib (son equivalentes; la vista previa de Claude rechaza archivos de texto con esos bytes).

111. **Cámara renovada y vídeos de obra** (petición del usuario: «interfaz de cámara con más estilo actual» y poder añadir vídeos).
    `camera.js` rehecho: `openCamera({ video })` con controles de cristal (`--cam-glass`, `backdrop-filter`), arriba ✕ · chip de
    resolución (Mpx en foto, «720p · 30 fps» en vídeo; abre el menú de cámaras de antes) / contador rojo «● 00:12» al grabar ·
    «✓ Listo n»; columna derecha `.camera-side` con flash (un botón que cambia off → al disparar → linterna; en vídeo off/linterna),
    cuadrícula (`obraplan.cameraGrid`, ajustada al área real de la imagen con `fitGrid`) y micrófono (`obraplan.cameraMic`); abajo
    `.camera-dock` con tira de miniaturas, pastillas de zoom (0,5× si la cámara baja de 1, 1×, 2×, 5×; la activa muestra el valor
    exacto; zoom digital solo en fotos porque no se grabaría), selector **Foto / Vídeo** (también deslizando en horizontal sobre la
    imagen) y fila última captura · disparador · cambiar cámara. **Vídeo**: al pasar a vídeo se reabre la cámara a 1280×720 30 fps
    con audio (si no hay permiso de micrófono, sin sonido), `MediaRecorder` con `recordMime()` de `video.js` (MP4 si se puede, si no
    WebM) a 2,5 Mbps, portada = fotograma al empezar, duración en la miniatura, tope 10 min, `wakeLock`; disparador rojo que pasa a
    cuadrado al grabar; mientras graba se ocultan modos/miniaturas y se bloquean cambiar cámara, micrófono y Listo. ✕ al grabar
    solo para la grabación; Atrás y Listo la paran y la conservan. Vista previa con `<video controls>` para los vídeos. En horizontal
    (≤ 540 px de alto) el dock pasa a una columna a la derecha y la columna de ajustes a la izquierda. PC: Espacio/Intro dispara o
    graba, Esc cierra, F flash, G cuadrícula. **Vídeos en fotos de obra**: `choosePhotos({ video: true })` (galería `image/*,video/*`,
    modo vídeo de la cámara, «Grabar un vídeo» con la cámara del sistema si la integrada falla) en puntos del plano, tareas y
    partes; `savePhotos` guarda los vídeos (`saveVideo`: los reduce a 720p con `compressVideo` solo si hace falta, con
    `progressToast`). `fileIsVideo(id)`/`isVideoMeta` en `db.js`; `mountAnnotatedPhoto` muestra un reproductor si es vídeo (sin
    anotar ni zoom); `mediaList(ids)` + `mediaThumb(m, attrs, alt)` en `photoannotate.js` = miniaturas (`<video #t=0.1>` con ▶
    `.media-play`) en tareas y partes; los visores ocultan «Anotar foto» con vídeos; informes impresos de tareas y partes
    omiten los vídeos. Los datos siguen en `photoIds` (sin cambio de formato). Pruebas `tests/e2e/camera.test.mjs` (fotos +
    cuadrícula + flash; vídeo grabado con la cámara simulada → punto del plano con 1 foto y 1 vídeo, reproductor sin «Anotar»;
    PC con teclado). **Confirmar en el teléfono**: formato que graba Chrome Android (MP4/WebM), orientación del vídeo en vertical,
    flash/linterna al grabar y zoom de la cámara al grabar.

112. **Solo avisos importantes** (petición del usuario: «no quiero que salgan esas notificaciones, solo para que diga que hay que
    actualizar la app, cuando borro algo y para avisar de las tareas»). Filtro central en `toast()` de `ui.js` (`toastAllowed`):
    se muestran los errores y advertencias (`'error'`, `'warn'`: algo no se hizo), los que tienen botón (`action`: Deshacer, Ver
    novedades, Abrir lo restaurado, Cancelar del corte por cara, Cerrar y resaltar la zona…), los de actualización
    (`key: 'update-check'` y el aviso de novedades tras actualizar) y todo lo que hable de borrar (`DELETE_WORDS`: eliminad,
    papelera, borrad, vacía, quitad) u opción `important: true`. El resto (confirmaciones «Guardado», «Proyecto creado»,
    «Copiado»…) se descarta y `toast` devuelve un aviso vacío (`silent`). `progressToast` (subidas, copias, reducir vídeos) no
    cambia. Los recordatorios de tareas son notificaciones del sistema (`reminders.js`), no pasan por aquí. Prueba e2e «avisos»
    ampliada. **Al añadir un aviso nuevo**: si debe verse siempre, `important: true`.

113. **Visor 3D en el teléfono en horizontal y «solo el modelo»** (captura del usuario en horizontal, marcada en rojo). Bloque
    final de `styles.css` (nº 113), `@media (orientation: landscape) and (max-height: 540px)`: panel de detalles **estrecho**
    (`--dock-w: clamp(196px, 27vw, 236px)`, antes `min(300px, 42vw)`) pegado a la derecha, con propiedades apiladas (nombre
    arriba, valor debajo) y botones de dos en dos; la barra `.m3d-rail` del teléfono pasa a **columna** pegada al borde izquierdo
    del panel (`right: dock-r + 6px`, abajo), crece **hacia arriba** (`rail-up`, botones de 40 px, la columna se desliza si no
    cabe) y, **plegada, deja visible el botón del panel** (`[data-act=panel]`) encima del de desplegar; los menús (`.m3d-pop`) se
    abren abajo a la izquierda de la barra y el de medir no la tapa. **Solo el modelo** (PC y teléfono): botón `data-act=immersive`
    (icono `focus`) en la barra de título → `.m3d.immersive` oculta la barra de título y pide pantalla completa
    (`requestFullscreen({ navigationUI: 'hide' })`, sin las barras de Android); botón redondo `.m3d-exit-immersive` arriba a la
    izquierda para salir; Esc sale antes de cerrar el visor; si el sistema sale de la pantalla completa (`fullscreenchange`)
    se vuelve a la vista normal; al cerrar el visor se sale. Pruebas e2e en `model3d.test.mjs` (horizontal 832×384, tamaño del
    teléfono del usuario, y PC con Esc).

114. **Proyecto de prueba completo** (petición del usuario, 30/11/2026; sin cambios en la app). `scripts/proyecto-prueba/`:
    `pdfs.mjs` dibuja con pdf-lib 11 planos A1 vectoriales con texto buscable (UMA-01, VEX-02, TABLERO TG-1, TERMA T-01…; uno con
    la página girada 90°, uno de 2 hojas, A-103 en revisión A y B) y una ficha técnica; `build.mjs` crea dentro de la app (con
    `createProject/createTask/fileToSheets/createForm`…) 3 proyectos: **Torre Empresarial Miraflores (PRUEBA)** con 20 personas,
    120 tareas (todos los estados, vencidas, sin asignar, sin plano, con lista, comentarios, etiquetas, fotos y 2 vídeos; fechas
    repartidas en 12 semanas para las gráficas), 10 planos en 5 carpetas + subcarpeta (documento de 2 hojas, versiones, escala
    1:100 calibrada), anotaciones y mediciones de todos los tipos (también recorte, línea múltiple, zona y anotaciones sobre una
    foto), puntos de fotos (uno con vídeo), enlaces entre planos y a un modelo 3D, adjuntos (PDF, foto, IFC), 11 partes (diarios,
    calidad con no conformidad → tarea, seguridad, plantilla propia «Recepción de equipos HVAC», firmados y cerrados), 2 modelos
    3D y papelera (plano, tareas, fotos, modelo); además «Residencial Los Álamos» (100 % cerrado) y «Hospital Regional Sur» (sin
    planos). Descarga la copia con `buildBackupZip` y `sinprefs.py` quita las preferencias (si no, al restaurarla cambiaría el tema
    y la configuración de quien la carga). Salida en `scripts/proyecto-prueba/out/` (no se sube; 9 MB). Verificado restaurándola en
    un teléfono vacío desde ⚙ › Copia de seguridad › Restaurar: 3 proyectos, 132 tareas, 97 archivos, sin errores.

115. **Sin parpadeo al navegar** (queja del usuario: «parpadeo constante al abrir un plano, ir atrás, abrir una tarea…»).
    Medido grabando la pantalla fotograma a fotograma (CDP `Page.startScreencast`) con el proyecto de prueba: tras cada
    transición la pantalla entera bajaba casi a negro (luminancia 94 → 6) y volvía a aparecer en ~0,3 s. Causa: durante la View
    Transition `html[data-nav] #view > *` pone `animation: none` (para no duplicar la entrada) y, al quitar `data-nav`, la
    animación de entrada (`view-in`, y `fade` del visor de planos, que oscurecía también su barra) **empezaba de cero** desde
    opacidad 0. Arreglo: `markEntered()` (`app.js`) añade `.entered` a `#view` justo antes de quitar `data-nav` (y, sin
    transición, a los 450 ms de pintar) y `#view.entered > *, … { animation: none }` en `styles.css`. Además, volver a pintar la
    misma pantalla (`ctx.rerender` tras guardar) ya no repite la entrada. Lo que queda es el fundido propio de la transición.
    Prueba e2e «sin parpadeo» (`app.test.mjs`; falla sin el arreglo: 5 animaciones reiniciadas).

116. **Menú ⋮ de cada proyecto en el inicio** (captura del usuario). `js/project/projectactions.js`: `projectMenu(project)` (hoja de
    acciones: Ajustes del proyecto → `#/p/:id/settings`, **Descargar copia de seguridad (.zip)**, **Eliminar proyecto** solo si
    `isAdmin`), `downloadProjectBackup(project)` (`buildBackupZip(onProgress, { projectId })` + `snapshot({ projectId })` de
    `devicebackup.js`: solo las filas y archivos de ese proyecto, `prefs: null`; descarga `PlanMark-<código>-AAAA-MM-DD.zip`) y
    `deleteProjectDialog(project)`: aviso rojo «No va a la papelera: se borra para siempre», qué se elimina (planos, tareas,
    fotos y vídeos sin contar las imágenes de los planos, partes, modelos) y cuánto espacio libera, botón para descargar la copia
    antes (marca «✓ Copia descargada»), casilla «Entiendo que se borrará para siempre» que habilita «Eliminar definitivamente».
    Ajustes del proyecto usa la misma ventana y ofrece también la copia .zip (el .json sigue). El botón ⤓ de «Proyectos» (y el
    enlace de la pantalla vacía) acepta **.zip** (`restoreFromZip`) además de .json. El ⋮ (`.project-more` en `.project-foot`)
    hace `preventDefault` para no abrir el proyecto. v122: el ⋮ era difícil de tocar → círculo visible de 48 px con icono de 24 px y
    zona táctil de 64 px (`::before` con `inset: -8px`). Prueba e2e `tests/e2e/projectmenu.test.mjs` (teléfono y PC: copia solo
    de ese proyecto, borrar, volver a cargarlo completo).

117. **El botón flotante + ya no tapa lo último de la lista** (captura del usuario: tapaba el ⋮ del último proyecto). En el móvil
    (≤ 900 px), `#view:has(.fab)` lleva `padding-bottom: 108px + safe-area` (el + ocupa 22 + 58 px desde abajo): en el inicio,
    Planos, Modelos… la última tarjeta siempre puede subir por encima. Prueba e2e en `projectmenu.test.mjs`.

118. **App Android de demostración (APK)** (petición del usuario: ver cuánto pesa y cómo se mueve como app nativa; sin cambios en la
    web). Proyecto `android/` (Gradle 8.14 + AGP 8.13.2, Java, sin Kotlin; `app.planmark.demo`, minSdk 24, targetSdk 35,
    `androidx.webkit` 1.12.1). `MainActivity.java`: WebView que sirve la web **empaquetada** (`assets/www`) desde
    `https://appassets.androidplatform.net/index.html` con `WebViewAssetLoader` (origen seguro: IndexedDB, módulos, service
    worker —también interceptado con `ServiceWorkerController`—, cámara); `/api/*` → 404 (arranca en modo local); permisos de
    cámara/micrófono en tiempo de ejecución (`onPermissionRequest`); selector de archivos (`onShowFileChooser`, `*/*` si no hay un
    tipo concreto); vídeo a pantalla completa (`onShowCustomView`); Atrás = `history.back()` de la web; enlaces externos al sistema;
    **descargas**: un script inyectado (`DOWNLOAD_SHIM`, en `onPageFinished`) intercepta los `<a download>` con `blob:`/`data:` y
    los pasa al puente `PlanMarkAndroid.saveBase64` → carpeta Descargas (MediaStore en Android 10+). Iconos del lanzador
    generados de `icons/` (adaptable con `icon-maskable-512.png` sobre #011E4C). Firma de demostración (`app/demo.keystore`,
    se crea sola; no vale para Play Store). **`npm run android`** (`scripts/android.mjs`): copia index/manifest/sw/css/js/icons/
    vendor a `android/app/src/main/assets/www`, genera el keystore y compila `assembleRelease` (minify) → `android/PlanMark-demo-vNN.apk`
    (v123: **3,9 MB**, 24 MB descomprimido; casi todo es web-ifc). Necesita JDK 17+, Gradle 8.13+ y el SDK en `ANDROID_HOME`
    (en el contenedor: `/opt/android-sdk`, instalado con `sdkmanager "platforms;android-35" "build-tools;35.0.0"`; licencia
    aceptada por el usuario; `dl.google.com` añadido a la red del entorno). **Trampas del contenedor**: Gradle no hereda el proxy
    (el script le pasa `-Dhttps.proxyHost/Port` desde `HTTPS_PROXY`) y Maven Central devuelve 404 al azar a través del proxy →
    espejo local con reintentos (`MAVEN_MIRROR=http://127.0.0.1:8765/`, script en el scratchpad que reintenta con curl; lo lee
    `settings.gradle`). Sin `/dev/kvm` no hay emulador: **no se probó en un Android real**. Limitaciones del WebView: sin
    notificaciones del sistema (los avisos de tareas no saltan), sin `window.open`/imprimir informes, sin `navigator.share`. Los
    datos de la app son **independientes** de los de Chrome/GitHub Pages (pasar con una copia .zip).

119. **Autoría de las anotaciones del plano** (petición del usuario, trabajo en equipo). Al seleccionar una anotación (pulsación
    larga) la barra `#sel-bar` muestra arriba `#sel-info`: «Creada por X · fecha y hora» (`author`, `createdAt`) y, si se cambió,
    «Modificada por Y · fecha y hora» (`markupInfoHTML` en `viewer.js`, con año). `markup.js` → `stampEdit(m)` pone `editedBy`
    (`userName()`) y `editedAt` al mover/redimensionar (`endEdit`), recolorear y recortar; deshacer devuelve los valores de antes;
    una copia (`duplicateSelected`) es de quien la copia, sin «Modificada». Se sincronizan como campos del markup. En horizontal
    va en una línea. Con una anotación seleccionada se oculta `#view-rail` (tapaba copiar/eliminar en horizontal). Prueba e2e
    «anotar: al seleccionar se ve quién la hizo…» (teléfono y PC).

120. **Visor de planos en horizontal y «ver solo el plano» en el teléfono** (captura del usuario). Bloque final de `styles.css`
    (nº 120): en `@media (orientation: landscape) and (max-height: 540px)` `#view-rail` vuelve a ser **columna** pegada a la
    derecha que crece **hacia arriba** desde el botón de la esquina (`rail-up`; la barra de anotar `.markup-rail` sigue en fila,
    nº 67); el desplegable de enlaces se abre a su izquierda alineado abajo (`.rail-tools` sin `overflow`: recortaría el
    `.flyout`). **Solo el plano** en ≤ 900 px: el botón `#focus-toggle` (antes solo en escritorio) pone `.viewer.viewer-full`
    (oculta `.viewer-toolbar`) y pide pantalla completa (`requestFullscreen({ navigationUI: 'hide' })`); se sale con
    `#exit-full` (botón redondo arriba a la derecha), al salir el sistema de la pantalla completa (`fullscreenchange`, p. ej.
    Atrás) o al cambiar de pantalla. En escritorio sigue el nº 56. Prueba e2e «visor en horizontal (teléfono)…» (832×384).

121. **Menú desplegable en el visor de fotos del plano** (captura del usuario: el bloque de abajo tapaba media foto).
    `openPhotoViewer` (`photopins.js`): la foto ocupa toda la ventana; `.pv-info` se sustituye por `.pv-menu` (absoluto dentro de
    `.pv`): botón redondo de cristal `#pv-menu-btn` abajo a la derecha (⋮; abierto, fondo `--accent` y ˅) que despliega **hacia
    arriba** `#pv-panel` (cristal `--pane-*`, animación `pv-pop`): autor y fecha (`.pv-meta`), descripción (`#pv-caption`) y
    acciones en filas con icono (`.pv-item[data-pv=…]`, «Eliminar punto» en rojo tras un separador). Empieza plegado al abrir el
    visor y sigue abierto al pasar de foto (`menuOpen`); tocar la foto lo pliega. El zoom de la foto pasa a la izquierda
    (`.pv .photo-zoom`). En horizontal el panel es de dos columnas (información | acciones). Las flechas ← → no actúan mientras se
    escribe la descripción. Tareas y partes siguen con su `.pv-info` (solo «Anotar foto»). Prueba e2e «fotos del plano: … menú
    desplegable» (teléfono y PC).

122. **La app ya no se queda en el logo con mala cobertura** (informe del usuario: «se queda en el logo cuando abro la app»;
    después arrancó sola; no se reprodujo con datos grandes ni al actualizar de v123 a v127). Causa probable: red conectada
    pero que no avanza (su captura marcaba 0 kB/s) → el service worker, red primero sin límite, esperaba al servidor en cada
    archivo. `sw.js` → `networkFirst(e, request)`: si la red no contesta en `NET_TIMEOUT` (3 s) y hay copia, responde con la
    copia; tras un tiempo agotado, durante `SLOW_FOR` (30 s) sirve la copia al momento (el arranque pide archivos en cadena) hasta
    que una respuesta llega rápido; la descarga sigue en segundo plano (`e.waitUntil`) y guarda la versión nueva. Sin copia, se
    espera a la red. `sync.js` → `detectServer`: si el dispositivo ya sabe que no hay servidor (`obraplan.noServer`, se pone
    cuando `api/health` contesta y no es la app) espera 1,5 s en vez de 4. `serveApp` de `helpers.mjs` tiene `stall(true/false)`
    (peticiones sin responder). Prueba e2e `tests/e2e/offline.test.mjs` (falla sin el arreglo; con él pinta en ~4,7 s).

123. **La tarea creada desde una foto va pegada a su icono** (captura del usuario: con zoom quedaba lejos y parecía de otro
    punto). Antes «Crear tarea con la foto» la ponía a ~30 px de pantalla calculados con el zoom del momento. Ahora `createTask`
    guarda `photoPinId` (y `x/y` = el punto de fotos) y `drawPins` (`viewer.js`) la dibuja en el punto de la foto con
    `.pin-on-photo`: insignia de 26 px en la esquina superior derecha del icono de la cámara (`translate` después de
    `scale(var(--inv))`, así la separación escala con el icono), varias en fila (`--k`). `photoOf(t)` también reconoce las
    tareas antiguas creadas así (misma `y` que el punto, `x` un poco a la derecha y con fotos); `taskPos(t)` da la posición para
    centrar (lista, `?task=`). Mover el punto de fotos (`movePhotoTo`) vincula esas antiguas y las lleva con él; arrastrar la
    tarea la separa (`photoPinDetached`, se deshace con ↶). Si el punto ya no está, la tarea se dibuja en su `x/y`. `importProject` reasigna `photoPinId`. Prueba e2e
    «fotos del plano: la tarea creada desde una foto queda pegada…» (teléfono y PC, con zoom).

124. **Configuración: cada opción abre solo su ventana** (captura del usuario: todas las opciones del menú ⚙ llevaban a la misma
    página larga). `renderAppSettings(view, section)` (`appsettings.js`): sin sección, en el **teléfono** pinta un índice
    (`.config-index`: filas `.config-index-item` con icono, título, descripción y ›) y en **PC** abre la primera (Perfil);
    con sección, título con su icono (`.config-title`), «← Configuración» (teléfono, `.config-back`) o «← Proyectos» (PC) y
    `.config-layout.config-single`: todas las tarjetas se siguen creando (la lógica no cambió) pero solo la elegida está
    visible (`hidden` en las demás; su `h3` se oculta porque el título ya está arriba). En PC queda la columna `.config-nav`
    de la izquierda; en el teléfono se oculta. `navDepth` de `app.js`: `#/config/<sección>` = 2 (entra deslizándose desde
    el índice). Pruebas e2e «configuración en el teléfono…» y «…en PC».

125. **Perfil con los datos de un colaborador** (captura del usuario: el Perfil solo pedía el nombre). ⚙ › Perfil (`#sec-perfil`
    en `appsettings.js`): nombre*, cargo, empresa, email, teléfono y color (como la ficha de Equipo de `team.js`); el nombre sigue
    en `obraplan.user` y el resto en `obraplan.profile` (`userProfile/setUserProfile` en `ui.js`; en `SYNCED` de `prefs.js`, así
    viaja en las copias y en la cuenta). Casilla «Aparecer con estos datos en el Equipo de todos mis proyectos» (`inTeams`, por
    defecto sí): al guardar, `syncSelfMember(antes, yo)` (`js/core/profile.js`) crea o actualiza la ficha de esa persona en el Equipo de
    cada proyecto donde puede editar, buscándola por `selfOf` (= `currentUserId()`: 'local' o el id de la cuenta, para que en
    modo equipo cada uno solo marque la suya), por email o por el nombre anterior; al crear un proyecto, `addSelfToNewProjects`.
    En modo equipo el nombre y el email son los de la cuenta (solo lectura, se cambian en Mi cuenta). Prueba e2e «perfil: los
    mismos datos que un colaborador…» (teléfono y PC).

126. **Vista previa del avatar en el Perfil** (pregunta del usuario: «¿para qué son los colores?» → es el color del círculo con
    las iniciales, `avatar()` de `ui.js`, que se ve en Equipo, Tareas, la ficha, el visor y el Panel). Arriba del formulario
    `.profile-preview`: `#profile-avatar` (64 px, iniciales con `initials()`, fondo del color elegido, aro como una cuenta de
    Google), nombre y «cargo · empresa»; se redibuja con cada `input`/`change` del formulario. Prueba e2e del Perfil ampliada.

127. **Nombre completo del plano abajo en el centro del visor, con renombrar** (captura del usuario). `#sheet-title-chip`
    (`viewertpl.js`): `#stc-name` = `sheetLabel(sheet)` (hasta 3 líneas en el teléfono vertical, 2 en horizontal y PC) y lápiz
    `#stc-rename` (clase `write`: los seguidores no lo ven) → diálogo «Renombrar el plano» (o «el documento», que cambia
    `docName` de todas sus páginas); al guardar se actualizan el chip, el título de la barra (`.sheet-switch-name`) y
    `document.title`. Posición: PC abajo centrado (encima de ‹ Pág. › si es documento); teléfono vertical encima de la fila
    del chip de versión, casi todo el ancho y más estrecho con la barra desplegada; horizontal abajo centrado entre el chip
    de versión y la barra. Se oculta con «ver solo el plano» (`.viewer-full` y `.viewer-focus`), al anotar (`mode-draw`), con
    una anotación seleccionada y al comparar. Prueba e2e «visor: nombre completo del plano…» (teléfono, horizontal y PC).

128. **Compartir un proyecto con enlace o QR, sin servidor** (petición del usuario: «invitar a alguien con un link o QR»;
    se le explicó que la colaboración en vivo necesita publicar el servidor y eligió «solo compartir una copia»).
    `js/backup/shareproject.js` → `shareProjectDialog(project)` (⋮ del proyecto «Compartir proyecto (enlace o QR)» y Equipo ›
    «Invitar a alguien», solo en modo local): 1) **copia** `.zip` del proyecto (`buildBackupZip({ projectId })`) enviada con
    `navigator.share({ files })` si `canShare` lo permite (WhatsApp, correo…); si no, se descarga con instrucciones; 2) **enlace
    + QR** (`receiveUrl` = esta misma instalación `#/recibir?p=<proyecto>&de=<nombre>`; QR con `qrcode-generator` 2.0.4,
    devDependency copiada a `vendor/qrcode/qrcode.mjs` por `npm run vendor`, licencia MIT en la cabecera), «Copiar enlace» y
    «Enviar enlace». `js/views/receive.js` → `renderReceive` (ruta `#/recibir` en `app.js`): «X te ha compartido el proyecto
    «P»», elegir el .zip → `zipProjects(file)` (`devicebackup.js`, lee `datos.json` sin restaurar) muestra proyectos, planos y
    tareas y «ya lo tienes»; «Abrir el proyecto» → `restoreFromZip` (ahora devuelve `projectIds`) y abre sus Planos; si ya
    existía, confirma antes de reemplazar. **App instalada**: `share_target` en `manifest.webmanifest` (POST multipart a
    `./recibir-archivo`, archivos .zip); `sw.js` → `receiveShared` guarda el archivo en la caché `obraplan-inbox` («compartido»)
    y redirige a `#/recibir?inbox=1`, que lo carga solo (la caché se borra al abrirlo). Chrome aplica el `share_target` cuando
    actualiza la app instalada (puede tardar ~1 día o reinstalar). Es una **copia**: los cambios de cada uno no se juntan.
    Pruebas e2e `tests/e2e/share.test.mjs` (teléfono con menú de compartir simulado y recepción en otro teléfono vacío, PC con
    descarga, y recepción por el share target con el service worker).

129. **Tutoriales apagados por defecto** (petición del usuario antes de pasarle la app a un amigo). `autoTutorials()` en
    `tutorials.js` solo es verdadero con `obraplan.tutorialsAuto = '1'` (antes, sin la clave, salían solos salvo con
    `navigator.webdriver`). Siguen en ⚙ › Tutoriales (lista para abrir cualquiera, casilla «Mostrar cada tutorial la primera
    vez que uso una función» y «Mostrarlos otra vez al usar cada función», que borra los vistos y la activa). Prueba e2e
    «tutoriales» ampliada (por defecto no sale ninguno y la casilla está desmarcada; activarla desde la casilla).

130. **Tema por defecto al instalar: «Como el sistema» con Azul Acero** (petición del usuario). `DEFAULT` de `theme.js` =
    `{ mode: 'system', preset: 'acero' }`; un tema guardado que ya no existe (Grafito, Personalizado…) sigue pasando a
    `sistema` (`LEGACY_PRESET`). Quien nunca eligió tema (sin `obraplan.themeConfig`) también pasa a Azul Acero.
    `meta theme-color` de `index.html` = `#0B1530` (barra de Acero oscuro) antes de que la app aplique el tema.
    Prueba e2e «temas: al instalar la app…».

131. **Verificación en dos pasos de las tareas** (lista de mejoras dada al usuario, 30/11/2026: «punch list» como Fieldwire).
    `applyStatus(task, estado, quien)` en `db.js` (todos los cambios de estado pasan por aquí: ficha, edición, cambio en bloque y
    tablero): «Completada» guarda `completedBy` (queda **pendiente de verificar**), «Verificada» guarda `verifiedBy/verifiedAt`,
    reabrir los borra; `reopenStatus` recuerda la prioridad. `rejectTask(task, motivo, quien)`: vuelve a `reopenStatus`, añade
    `rejections[]` y el comentario «✗ Rechazada: …». Permisos (`taskDetail.js`): `canVerifyTask` = quien la creó o el administrador;
    el responsable solo ve los estados sin «Verificada» (`statusesFor`) y no puede cambiar una tarea ya verificada. Ficha:
    bloque `.tv-verify` (pendiente con **Verificar / Rechazar** —el motivo es obligatorio—, verificada, o rechazada con el último
    motivo). Lista: insignia «Rechazada» en las abiertas que se rechazaron. Menú lateral: acceso **«Por verificar»**
    (`status=done`). Servidor: en una tarea ajena el responsable no puede poner `verified`; se aceptan `completedBy`,
    `verifiedBy/At`, `reopenStatus` y (solo el admin) `rejections`. **Arreglo de paso** en `modal()` (`ui.js`): un primer
    «Guardar» con un campo obligatorio vacío contaba como envío y el siguiente en < 500 ms se ignoraba. Pruebas: servidor (21) y
    e2e «tareas: verificación en dos pasos…» (teléfono y PC).
132. **Citas a otros planos dentro del dibujo** («VER A-501», «DETALLE 3/E-02»). `js/plans/autolinks.js`: `sheetCode(sheet)` lee el código
    del principio del nombre del plano (1-4 letras, separador opcional, número, «.N» y letra opcionales; normalizado sin ceros a
    la izquierda: «E-01» = «E1»); `sheetCodes` descarta los códigos repetidos; `autoLinksFor(sheet, sheets)` busca en el texto del
    PDF (`sheetTextIndex`, nº 70) los códigos **en mayúsculas** de otros planos (no el suyo) y estima la caja por la posición de los
    caracteres (texto girado: todo el trozo). Visor: capa `#auto-links` (recuadros azules, sin eventos), chip «Citas a otros
    planos (N)» en 👁 (`obraplan.autoLinks`, por dispositivo); el toque se comprueba en `endPointer` con `autoLinkAt(p)` (la capa
    `.pins` va encima y se quedaba con los toques) con margen de 10 px de pantalla; en PC el cursor pasa a mano
    (`.over-auto-link`). Ocultas al anotar y al comparar. Solo PDF (sin OCR). Prueba e2e «visor: los códigos de otros planos…»
    (teléfono y PC).
133. **(Quitado en la v165, nº 160: al usuario no le gustó; se borró `titleblock.js`.) Nombre de cada plano leído del cajetín** (al subir PDF). `js/plans/titleblock.js` → `titleBlockNames(pages)` (índices de texto
    de `sheetTextIndex`): zona del cajetín = abajo a la derecha (x > .55 e y > .55), franja derecha (x > .8) o inferior (y > .88);
    **código** = el que sigue a una etiqueta «LÁMINA / PLANO N° / HOJA / CÓDIGO» (a la derecha o debajo, `valueAfter`) o, si no, el
    código de letra más grande del cajetín (se descartan formatos A0-A4 y «R-1/REV»); **título** = el que sigue a «TÍTULO /
    CONTENIDO / DESCRIPCIÓN / PLANO» o el texto sin cifras de letra más grande, más la línea siguiente si tiene el mismo tamaño
    (`withNextLine`); se ignoran etiquetas y los textos que se repiten en ≥ 60 % de las hojas (proyecto, empresa).
    `plans.js`: casilla «Leer el código y el nombre de cada plano del cajetín» en Subir planos (recordada en
    `obraplan.readTitleBlock`, por defecto sí) → `titleBlockProposals` al terminar la subida y, **después** de refrescar la lista
    (el cambio de pantalla cerraba la ventana: se espera al evento `obraplan:route`), `titleBlockDialog`: lista con casilla + nombre editable (tachado el actual) y
    «Aplicar nombres»; si hay otra ventana abierta, aviso con «Revisar». Solo PDF con texto. Prueba e2e «subir planos: el código
    y el título se leen del cajetín…» (teléfono y PC; PDF de 3 hojas, una sin cajetín).
134. **(Sustituido por el nº 136.) Sello en las fotos de la cámara** (fecha y hora, proyecto, autor, GPS). `js/media/photostamp.js`: ajustes `obraplan.photoStamp`
    (`{ on: false, gps, project, author }`, en `SYNCED` de `prefs.js`), `setStampProject` (lo llama `app.js` al cargar un
    proyecto), `warmPosition` (la cámara pide la ubicación al abrirse; `position()` espera ≤ 1,5 s y vale 5 min),
    `stampLines` y `stampPhoto` (franja con degradado oscuro abajo y texto blanco proporcional, JPEG 0,92 a la misma
    resolución: **se pierde el EXIF** de esa foto) y `maybeStamp`, que `camera.js` aplica a cada foto tras el zoom digital. Solo
    fotos de la cámara de la app (la galería no: su fecha no sería la de la foto) y no vídeos. ⚙ › Fotos y cámara: casilla, qué
    incluir (activar GPS pide el permiso al momento) y vista previa. Prueba e2e en `camera.test.mjs` (GPS simulado, franja
    oscura abajo, líneas exactas, misma resolución).
135. **(Sustituido por el nº 136: ya no hay vista previa ni panel de ajustes.) Sello en directo, botón y ajustes dentro de la cámara** (petición del usuario). `camera.js`: capa `.camera-stamp` sobre la imagen
    visible (la coloca `fitGrid` igual que la cuadrícula, con `--stamp-base` = 3,2 % del lado menor de la imagen, como en la foto,
    y `--stamp-lift` para subir por encima de los controles de abajo si los tapan), redibujada cada segundo con `liveStampInfo()`
    de `photostamp.js` («Buscando ubicación GPS…» mientras llega); oculta en modo vídeo. Botones nuevos en `.camera-side`:
    **sello** (`data-cam=stamp`, icono de tampón, amarillo si está activo; tecla **S** en PC) y **ajustes** (`data-cam=settings`) →
    panel `.camera-settings` de cristal dentro de la cámara (`trackOverlay`: Atrás lo cierra sin cerrar la cámara) con interruptores
    (`input.cs-switch`: sello, proyecto, mi nombre, GPS), calidad Original/Optimizada y «Todos los ajustes de Fotos y cámara»
    (cierra la cámara **devolviendo lo hecho**, como «Listo», y abre `#/config/fotos`). Trampa: `input[type=checkbox]` global
    (`width: auto`) pisa a `.cs-switch` por especificidad → usar `input.cs-switch`. Pruebas e2e en `camera.test.mjs` (teléfono y PC).
    **v140** (captura del usuario: el sello salía a media imagen porque `--stamp-lift` lo subía por encima de los controles): ya
    no se sube. Con el sello activado y en foto, si los controles van abajo (vertical y PC), `fitGrid` coloca el `<video>` solo en
    el hueco entre la barra de arriba (`.camera-top`) y el primer control de abajo (la tira de miniaturas o el zoom, reservando
    66 px para la tira cuando aún no hay fotos), así el pie de la imagen —y el sello— queda siempre visible y en su sitio real.
    Sin sello, en vídeo o en horizontal (controles a los lados) la imagen ocupa toda la pantalla como antes. Se recalcula al
    activar el sello, al cambiar de modo y al aparecer la tira. Prueba: el pie del sello = pie de la imagen y por encima del zoom.
136. **Fecha y hora automática en las fotos, sin vista previa ni menú** (al usuario no le gustó el panel de ajustes de la cámara
    ni que la imagen cambiara al activar el sello: **sustituye a los nº 134-135**). `js/media/photostamp.js` simplificado: solo
    `{ on }` (por defecto **activado**; `obraplan.photoStamp`, en `SYNCED`), `stampText(fecha)` = «30/11/2026 18:15» y
    `stampPhoto(blob, fecha)` = texto blanco en negrita (3,4 % del lado menor) con fondo oscuro redondeado **abajo a la izquierda**,
    JPEG 0,92 a la misma resolución (se pierde el EXIF); `maybeStamp` lo aplica en `camera.js` a cada foto. Sin proyecto, autor ni
    GPS. Cámara: sin capa de vista previa, sin botón ⚙ ni panel, `fitGrid` como antes (imagen a pantalla completa); queda el botón
    del sello (tampón, amarillo si está activo; tecla **S** en PC) que solo lo activa o desactiva con un aviso breve. ⚙ › Fotos y
    cámara: casilla «Imprimir la fecha y la hora…» y un ejemplo pequeño. Galería y vídeos no se marcan. Prueba e2e
    «fecha y hora en las fotos…» en `camera.test.mjs` (teléfono y PC: texto blanco en la esquina inferior izquierda y no a la
    derecha, sin capas nuevas en la cámara, quitarla con el botón/S, casilla en Configuración).
137. **Sin tira de miniaturas en la cámara** (captura del usuario: la miniatura que salía encima del zoom «está de más»). Se quitó
    `.camera-dock > .camera-strip` (nº 54/111): queda solo `.camera-last` junto al disparador (última captura + contador), que abre
    la vista previa `.camera-preview` en la **última**; dentro de la vista previa sigue su propia tira para pasar, borrar y ver la
    duración de los vídeos. Las pruebas cuentan las capturas con el número de `.camera-last` (`countIs` en `camera.test.mjs`).
138. **Cámara: «Listo» y «cambiar de cámara» intercambiados** (captura del usuario). `[data-cam=done]` (`.camera-done`) va ahora en
    `.camera-bottom`, a la derecha del disparador (48 px de alto; en horizontal, compacto y debajo del disparador), y
    `[data-cam=flip]` (`.camera-flip`, 44 px) en `.camera-top`, arriba a la derecha (si solo hay una cámara queda invisible pero
    ocupa su sitio, así el chip de resolución sigue centrado). Las pruebas usan `[data-cam=done]` sin `.camera-top`.
139. **Modelo de ejemplo 3D = edificio de oficinas grande** (petición del usuario: «un proyecto más grande y complejo»). Nuevo
    `js/models3d/ifcgen.js` (generador IFC4 común, sacado de `samplehouse.js`: `box/prism/cyl/carve` y `writeIfc(elementos, meta)`; ahora
    **comparte** los conjuntos de propiedades iguales y los puntos/direcciones repetidos → archivos mucho más pequeños; la
    vivienda sigue igual y la usan las pruebas de mediciones). Nuevo `js/models3d/samplebuilding.js` → `buildingIfc()`: «Torre Mirador»,
    huella 36 × 22 m, retícula de pilares 7,20 × 5,50, **sótano** de aparcamiento (muros de contención, rampa en la ampliación
    este, 18 coches, sala de instalaciones: depósitos de incendios y de agua, grupo de presión, grupo electrógeno, cuadro
    general), **planta baja** de 4,50 m (vestíbulo, recepción, puerta automática, marquesina), **7 plantas** de 3,60 m (forjados
    con huecos, 252 pilares, 396 vigas, núcleo de hormigón con 2 ascensores y escalera de dos tramos por planta, muro cortina
    por planta y fachada, salas de reuniones de vidrio, islas de puestos en las plantas 1-3) y **cubierta técnica** (peto, 2 UMA,
    2 enfriadoras, torre de refrigeración, 4 bombas, colectores de agua helada). Instalaciones por planta: conductos principales
    de impulsión y retorno, 5 ramales con cajas VAV y difusores, rejillas, colectores y ramales de rociadores con 336 rociadores,
    bandejas, cuadro de planta y 364 luminarias; montantes en el patinillo (impulsión, retorno, incendios, agua helada, agua
    fría). Cotas pensadas sin choques (conductos 5 cm bajo las vigas, rociadores 2 cm) salvo **una interferencia a propósito**
    en la Planta 3 (desagüe de condensados que atraviesa la viga del eje B) para probar «distancia mínima». ~2.200 elementos,
    IFC de 2,7 MB que se genera en ~0,2 s; `addSampleModel` lo guarda **comprimido** (gzip, ~480 KB, `pack: 'gz'`) como
    «Torre Mirador (ejemplo)» con `sample: 'torre'` (el botón «Añadir el modelo de ejemplo» sale si no hay ninguno con ese id: quien
    tenga la vivienda puede añadir la torre). Abre en ~1,3 s en el contenedor. `IFC_NAMES` (modelload.js) añade cuadros
    eléctricos, grupos electrógenos, torres de refrigeración y vegetación. Prueba e2e «modelo de ejemplo…» (comprimido, capas de
    estructura e instalaciones, > 2.000 elementos, nada pedido fuera de la app).
140. **Auditoría de código y carpetas por área** (petición del usuario: buenas prácticas, ordenar y particionar). Los 50 módulos sueltos
    de `js/` pasan a `core/`, `plans/`, `media/`, `models3d/`, `backup/` y `project/` (ver «Arquitectura»; `git mv`, rutas relativas
    reescritas por script, también `sw.js` —`importScripts('js/project/reminders-core.js')`—, `index.html` —`js/core/errorlog.js`—,
    pruebas, `scripts/check.mjs` y `scripts/proyecto-prueba`). Revisión con ESLint (temporal, no se añade al repo): 14 restos
    corregidos (importaciones y variables sin uso, una expresión con coma en `backupui.js`) y 0 errores; 53 exportaciones que solo
    se usaban dentro de su archivo pasan a internas y se quitan `PDFJS_VERSION` y `buildingElementCount` (sin uso). `fmtBytes`
    (`backupui.js`) y `fmtSize` (`ui.js`) eran dos formateadores de tamaño: queda `fmtSize` (con GB). Del visor 3D sale
    `js/models3d/viewsettings.js` (calidad de imagen y vistas estándar, sin estado). `viewer.js` y `model3d.js` siguen siendo un
    único cierre con estado compartido: partirlos más sería arriesgado. `check.mjs` comprueba ahora las importaciones sin usar.
    Comentarios antiguos que hablaban de jsDelivr corregidos (todo va en `vendor/`).
141. **(La lectura automática se quitó en la v186, nº 181.) Equipos sacados de los planos** (idea nº 1 de la lista dada al usuario el 01/12/2026). `js/plans/equipment.js`: prefijos por
    defecto `EQUIP_TYPES` (UMA, UMAE, AHU, FC, FCU, UE, UC, CU, UI, VRF, RTU, VEX, VE, EXT, EX, VIN, VI, INY, IN, UV, CH, CHL, ENF, TR, BAH, BAC, BC,
    BOM, VAV, CAV, TG, TD, TF, TC, cada uno con el nombre del tipo), editables en Equipos › Tipos (`obraplan.equipPrefixes`, en `SYNCED`).
    `sheetEquipment(sheet, sheets)` busca en el índice de texto (`sheetTextIndex`, nº 70) el prefijo en **mayúsculas** + número (con o
    sin guion/espacio) + letra opcional (ampliado: tramos tras el número «UI-3.11/2», nº 144; palabra en medio «VE-SAN2», nº 145), descarta los códigos de planos (`sheetCodes`, nº 132) y estima la caja con `spanBox` (sacada de
    `autolinks.js` y compartida); código normalizado `key` = «UMA-1» («UMA 01» y «UMA-01» son el mismo). `scanEquipment` agrupa todos
    los planos PDF (con avance) y muestra la forma más escrita. Almacén nuevo **`equipment`** (IndexedDB **versión 7**,
    `SYNCED_STORES`, exportar/importar con `photoIds` reasignados): `{ id, projectId, key, display, status, name, notes, photoIds,
    manual?, trashedAt? }`, se crea al tocar algo (`saveEquip`); estados `EQUIP_STATUS` pending/installed/tested/running con color.
    Pantalla **Equipos** (`#/p/:id/equipment`, `js/views/equipment.js`, icono `fan`, entre Tareas y Modelos 3D): barra apilada por
    estado, filtros por estado con números, buscador, grupos por tipo, «Añadir» a mano (`parseCode`; solo esos se pueden eliminar),
    CSV con «;» y BOM (desde la v169, Excel .xlsx: nº 164). Un equipo con datos sigue en la lista aunque se quite su prefijo. Ficha (`openEquipDialog`): estado
    (solo cambia sus botones, sin repintar: si no, se perdía lo que se escribía), descripción y notas (se guardan al salir del campo),
    fotos y vídeos, «En los planos» → `#/p/:id/plans/<plano>?find=<código>` (la búsqueda del visor lo centra). Los guardados van **en
    cola** (estado + descripción seguidos creaban dos documentos del mismo equipo). En el teléfono no se abre el teclado al abrir la
    ficha. **Visor**: capa `#equip-links` (recuadros verdes) y chip «Equipos (N)» en 👁 (`obraplan.equipLinks`, por dispositivo);
    `mountEquipLayer` devuelve `at(p, margen)` y `endPointer` lo comprueba antes que las citas → `openEquipByKey`. Tutorial `equipos`.
    Prueba e2e `tests/e2e/equipment.test.mjs` (teléfono y PC; PDF con UMA-01 en dos planos escrito de dos formas, «FC 3A», «TABLERO
    TG-1», palabras y códigos de planos que no cuentan).
142. **Reconocer texto dibujado (OCR)** (captura del usuario: su plano de AutoCAD 2022 tenía los rótulos técnicos en fuentes **SHX**,
    exportados como líneas: se ven pero no se pueden buscar; otra IA le había hecho OCR aparte). **Tesseract.js 6.0.1** con el español
    `4.0.0_best_int` (devDependencies `tesseract.js` y `@tesseract.js-data/spa`; `npm run vendor` copia a `vendor/tesseract/`:
    `tesseract.esm.min.js`, `worker.min.js`, `core/tesseract-core-simd-lstm.wasm.js` y `core/tesseract-core-lstm.wasm.js` —solo pide
    el que toca, con el wasm dentro— y `lang/spa.traineddata.gz`; ~10 MB, fuera de `SHELL`, el SW lo guarda al usarlo). `js/plans/ocr.js`:
    `ocrSheet(sheet)` dibuja la página con pdf.js **por trozos** de 2048 px (solape 384, escala `scaleFor` ≈ 250 ppp en A1 y ≤ 50 Mpx en
    total; los trozos sin tinta se saltan) y los lee con PSM 11 (texto disperso) **en horizontal y girados 90°** (rótulos verticales que
    se leen de abajo arriba; `setTransform(0,1,-1,0,h,0)` y vuelta px = y', py = h − x'); `useful` descarta lo poco fiable (filtro
    endurecido en el nº 143); si un rótulo sale entero en un trozo y cortado en el de al lado,
    queda el más largo. Se guarda en `meta` con la clave `plantext:v1:<pdf>:<pág>:ocr` (`ocrKeyOf` en `plantext.js`: aparte del texto del
    PDF, por dispositivo, no se sincroniza ni va en copias; `forgetPdfText`/`pruneOrphanText` la borran con el PDF) y `sheetTextIndex`
    lo suma al índice (`ocr: 1`) → búsqueda, citas, equipos y cajetín lo usan. `forgetTextMemo` tras guardar. El trabajo va con
    `progressToast` y **Cancelar** (`progressToast` acepta ahora `{ action }`), `wakeLock`, y libera los lectores al terminar (el
    `runOcr` inicial y el lector único `getWorker` se sustituyeron por la cola del nº 144 y el grupo de lectores del nº 143).
    `ocrDialog(ctx, plano?)`: «Solo este plano» / «Volver a reconocer» y «Todos los planos PDF sin reconocer (N)», con la explicación y el
    consejo **PDFSHX = 1** de AutoCAD. Entradas: visor ⋮ › «Reconocer texto dibujado (OCR)» (al terminar ese plano, el visor se vuelve a
    abrir: escucha el evento `obraplan:ocr`, nº 144),
    búsqueda de Planos sin resultados (botón «¿Está dibujado? Reconocer texto (OCR)», repite la búsqueda al terminar) y Equipos (pantalla
    vacía y «¿Falta algún equipo?» al final). Medido en el contenedor: ~1,2 s por trozo; un A1 son ~24 trozos × 2 pasadas (en un teléfono,
    varios minutos por plano). Confunde algún símbolo («Ø150» → «9150»). Solo planos PDF (no las imágenes sueltas). **v148**: si el idioma no se descarga (sin conexión la primera vez; la vista
    previa de Claude no sirve `.gz`), Tesseract lanza el error por su cuenta fuera de la promesa → «Algo ha fallado»; ahora `getPool`
    descarga antes `spa.traineddata.gz` y, si falla, lanza un error `ocrLoad` con un mensaje claro que no se registra (con
    `errorHandler` la promesa de Tesseract se quedaba colgada). Prueba e2e
    `tests/e2e/ocr.test.mjs` (PDF cuyo contenido es una imagen con rótulos y uno vertical; teléfono desde la búsqueda y PC desde ⋮).
143. **OCR más rápido y más limpio** (el usuario: «demora mucho»; pidió aceleración por hardware). **GPU**: Tesseract solo usa el
    procesador; los OCR con WebGPU (p. ej. ONNX Runtime Web) no sirven en su teléfono (Android 10: Chrome no ofrece WebGPU ahí).
    Se aprovechan los **núcleos**: `ocrThreads()` = mín(4, núcleos − 1, por memoria: ≥ 6 GB → 4, ≥ 4 → 3, ≥ 2 → 2) lectores en un
    `Tesseract.createScheduler()` (`getPool`; si alguno extra no arranca, se sigue con los que haya); la página se dibuja **por
    franjas** (una fila de trozos, hasta 3 de ancho, ≤ ~11 Mpx por lienzo) en vez de una vez por trozo, y la franja siguiente se dibuja
    mientras los lectores leen la actual (todos sus trozos, en horizontal y girados, a la vez). Medido en el contenedor (4 núcleos, A1
    con 20 000 rayas y 100 rótulos): **61 s → 24,5 s**, mismos resultados. Probado y descartado: el modelo `tessdata_fast` (18 s, pero
    lee peor: 45 rótulos en vez de 48 y junta textos). **Basura**: las rayas del dibujo daban cientos de «AN», «NN», «LAN», «7 ul»
    (543 textos para 100 rótulos); `useful` exige ahora confianza ≥ 60, ≥ 3 letras/cifras y un bloque con cifras de ≥ 2 caracteres
    («UMA-01», «400x200», «150») o una palabra de ≥ 4 letras con vocal. La prueba e2e comprueba que no se guarda basura.
144. **Código completo de los equipos y OCR automático en cola** (captura del usuario: «UI–3.11/2 SPLIT PARED» salía como «UI-3»; pidió
    que el OCR empiece solo al subir el plano si su texto no se puede leer, y que siga aunque la app no esté abierta).
    **Código**: la expresión de `equipment.js` admite tras el número tramos `.11`, `/2`, `-A1` (`ext`) y guiones largos de AutoCAD
    («UI–3», `DASH`); `keyOf(prefix, n, suffix, ext)` = «UI-3.11/2» (distinto de «UI-3.11/1»); `parseCode` igual; la exclusión de códigos
    de planos solo sin `ext`. **OCR automático**: `needsOcr(sheet)` (`ocr.js`) = no reconocido aún, < 200 trozos de texto en el PDF y
    (≥ 3000 segmentos de trazo en `getOperatorList` —`constructPath`, `argsArray[i][0].length`— o imagen y < 20 textos: escaneado).
    Casilla «Reconocer el texto dibujado (OCR)…» en Subir planos (`obraplan.autoOcr`, por defecto sí, en `SYNCED`) → `ocrIfNeeded`
    (`plans.js`) tras subir y también al subir una versión nueva. **Cola** en `meta` `ocr:queue` = [{ projectId, sheetId, force }]
    (`queueOcr`, `processQueue` → `drain`: de uno en uno, quita cada plano al terminarlo, evento `obraplan:ocr` { sheetId } —el visor lo
    escucha y se vuelve a abrir si es su plano—; Cancelar vacía la cola; un plano que falla se quita; sin lector se reintenta, salvo en
    la vista previa de Claude). `startOcrResume()` (desde `boot` de `app.js`): a los 6 s de abrir y al volver a la app continúa la cola.
    Si termina con la app en segundo plano y hay permiso de notificaciones, aviso del sistema. **Límite**: una web no puede trabajar con
    la app cerrada del todo (Android la para): sigue al volver a abrirla. Pruebas e2e: códigos «UI-3.11/1» y «UI-3.11/2» en
    `equipment.test.mjs`; en `ocr.test.mjs` subir un escaneado → OCR solo, PDF con texto y con 4000 rayitas (`needsOcr`), y la cola
    que continúa tras recargar.
145. **Códigos de equipos con una palabra en medio** (captura del usuario: «VE–SAN2» no salía en Equipos; solo las UI). La expresión de
    `equipment.js` admite, **con guion** tras el prefijo, una palabra de 1-6 letras antes del número (`sub`: «VE-SAN2», «VE-SAN-2»,
    «UE-AA01»; sin guion no, para no tomar «VER 2»); `keyOf(…, sub)` = «VE-SAN2»; `parseCode` igual; la exclusión de códigos de planos
    solo sin `sub` ni `ext`. Prefijos nuevos por defecto: EX, IN, UV. Como la detección se hace sobre el índice de texto guardado, los
    planos ya reconocidos por OCR no hay que repetirlos. Prueba e2e: «VE-SAN2» y «SUBE A NIVEL VE–SAN2» en `equipment.test.mjs` (el
    envío del formulario «Añadir» con Intro: el clic a veces no llegaba con la ventana animándose y el equipo cargado).
146. **Arreglo: la ventana «Subir planos» se cerraba sola a veces** (encontrado por una prueba e2e intermitente, 2 de cada 5). Carrera
    en `trackOverlay` (`ui.js`): al cerrarse el menú del + desde la app, `releaseOverlay` pide `history.back()`, que llega más tarde; si
    entretanto se abría otra ventana (la de subir, al elegir el archivo), el `popstate` volvía a una entrada anterior y la cerraba.
    Ahora `pendingBack` guarda la última capa abierta al pedir el «atrás»: en ese `popstate` las capas abiertas después no se cierran y
    la entrada actual pasa a ser la de la más nueva (`replaceState`), así Atrás la cierra después como siempre. Prueba e2e determinista
    «ventanas: una que se abre mientras llega el «atrás»…» en `app.test.mjs` (falla sin el arreglo).
147. **Mantenimiento (v153)** (el usuario pidió «iniciar con el mantenimiento» de la lista de mejoras dada el 01/12/2026; sin
    cambios visibles). **`viewer.js`** 1.441 → 1.117 líneas: `js/plans/viewport.js` (`createViewport`: `apply/fit/fitScale/zoomAt/
    zoomCenter/centerOn/toPlan` y el `ResizeObserver`; `pinScaleFor` y `MIN_SCALE` viven aquí), `js/plans/viewerhistory.js`
    (`createViewerHistory`: pilas, `record/recordPhoto/undo/redo/canUndo/canRedo`, ids de puntos recuperados), `js/plans/viewerfocus.js`
    (`bindViewerRail`, `bindViewerFocus`: «solo el plano» en PC y pantalla completa en el teléfono), `js/plans/viewercompare.js`
    (`bindViewerCompare`) y `mountAutoLinks` en `autolinks.js`. **Trampa**: en `viewer.js` el historial se llama `hist`, no `history`
    (taparía `window.history`, que el visor usa con `history.replaceState`). `isPhoneScreen()` en `ui.js` (visor de planos y 3D).
    **`model3d.js`** 1.669 → 1.494: la navegación con ratón pasa a `js/models3d/mousenav.js` (`createMouseNav`, guarda el punto de
    giro: `nav.pivot()/setPivot`). **CSS**: las 182 reglas del visor 3D (todo selector con `m3d`) pasan a `css/model3d.css`, enlazada
    en `index.html` justo después de `styles.css` (script de separación que respeta `@media/@supports` y parte listas mixtas;
    no está en el repo). Verificado con 28 capturas (inicio, Planos, Modelos y visor 3D con selección, Vistas y medir; teléfono
    oscuro/claro, horizontal 832×384 y PC) antes/después: **0 píxeles distintos**. Pendiente de esta línea: reordenar el resto de
    `styles.css` (bloques nº 105-146 añadidos al final que pisan reglas anteriores) con la misma comprobación por capturas.
    **Pruebas**: `--test-concurrency=3` y las del visor y anotaciones pasan de `app.test.mjs` a `tests/e2e/viewer.test.mjs`.
148. **Equipos › Tipos: los prefijos no se guardaban** (captura del usuario, v153: añadía prefijos y no se guardaban; su lista no tenía
    EX/IN/UV, así que había guardado la lista entera con una versión anterior y desde entonces quedaba congelada). En el simulador el
    guardado funcionaba: la causa probable es el toque en «Guardar» con el teclado abierto (al cerrarse el teclado la ventana se mueve y
    el toque se pierde). Ahora: `obraplan.equipPrefixes` guarda solo los cambios `{ add, remove }` respecto a `EQUIP_TYPES` (la lista
    entera antigua se convierte al leerla; `ADDED_LATER` = EX, IN, UV no cuentan como quitados), así los prefijos nuevos de serie llegan a
    todos. Diálogo con **etiquetas** (`.eq-prefix`, ✕ quita) y campo «Nuevo prefijo» + «Añadir» (o Intro); **cada cambio se guarda al
    momento**; lo escrito sin pulsar «Añadir» se guarda al pulsar «Listo» o al cerrar; sin botón Cancelar. `cleanPrefix` toma las letras
    del principio (hasta 6, sin tildes): «VE-SAN2» → «VE», con aviso «ya estaba». `modal()` acepta `onClose` (se llama al cerrarla de
    cualquier forma). La lista de Equipos se rehace al cerrar si cambió. Prueba e2e en `equipment.test.mjs` (teléfono y PC: lista
    antigua → aparecen EX/IN/UV, añadir varios, Intro, cerrar con ✕ guardando lo escrito, recargar, quitar TG).
149. **Prefijo nuevo → equipos al momento, sin volver a escanear** (petición del usuario: que al cambiar la lista se puedan buscar de nuevo
    o que la app guarde el texto y actualice la lista). Ya era así: todo el texto leído de los planos (PDF en `plantext:v1:…` y OCR en
    `…:ocr`, almacén `meta`) queda guardado y `scanEquipment` recalcula la lista con los prefijos actuales cada vez que se abre
    Equipos; el fallo era que el prefijo no se guardaba (nº 148). Ahora, al añadir un prefijo, el diálogo cuenta con `scanEquipment(…,
    { prefixes: añadidos })` cuántos equipos hay ya («1 equipo encontrado en los planos» / «aún no aparece en los planos») y la lista se
    rehace al cerrar. Prueba e2e: «CRAC-4» en el PDF de prueba no sale de serie y aparece al añadir CRAC.
150. **OCR en la vista previa de Claude** (captura del usuario en la app de escritorio de Windows: «El lector de texto no está
    disponible en la vista previa de Claude»). La vista previa no sirve `.gz` ni tipos genéricos (`application/octet-stream`; solo
    extensiones web: .js .wasm .json .txt…). El idioma (`@tesseract.js-data/spa` 4.0.0_best_int, gzip, 2,1 MB) va ahora como
    `vendor/tesseract/lang/spa-traineddata-gz.wasm` (los mismos bytes; se quitó el `.gz`) en todas partes. `ocr.js`: `LANG_PATH` =
    `…/spa-traineddata-gz.wasm?` → Tesseract pide `${langPath}/spa.traineddata` y esa parte queda como consulta; `gzip: false` (no añade
    `.gz`) y Tesseract descomprime al ver los bytes de gzip. La comprobación previa usa la misma dirección exacta (`LANG_URL`) para
    que la segunda descarga salga de la caché. Comprobado que la vista previa publica y sirve el archivo sin cambiar un byte (mismo
    sha256). Por qué no `{ code, data }` en `createWorker`: en tesseract.js 6.0.1 `initialize` usa `l.data` como nombre del idioma.
151. **OCR en PC (vista previa): «terminó» pero no salían equipos** (informe del usuario, v156, sin más datos). Puntos débiles
    corregidos: (1) desde Equipos, con todos los planos ya reconocidos, `ocrDialog` solo decía «ya está reconocido» y no había forma
    de repetirlo → opción **«Volver a reconocer todos los planos PDF (N)»** (`scope: 'redo'`, `force`); (2) un OCR sin ningún texto
    legible marcaba el plano como hecho (`saveOcr` con `[]`) → ahora no se guarda (se puede reintentar) y avisa «OCR sin
    resultados»; (3) la dirección del idioma pasa de `…wasm?` a `…wasm#` (`LANG_PATH`): el fragmento nunca llega al servidor,
    con «?» un alojamiento que no ignore la consulta podía devolver otra cosa; la comprobación previa pide `LANG_FILE` y exige los
    bytes de gzip (1F 8B) → si no, error `ocrLoad` explicado. Prueba e2e: la opción de repetir en Equipos y un servidor que responde
    HTML en vez del idioma. **Si sigue sin salir nada**: pedir al usuario el mensaje final del OCR («N textos encontrados…») y
    buscar un código en Planos; puede ser que el OCR lea mal sus rótulos (p. ej. «l» por «I») y el patrón de equipos no case.
152. **Códigos de equipos sin número** (captura del usuario en PC: «VI-OCU» no se podía añadir a mano —«Escribe un código con letras
    y número»— y en Equipos no salía ningún VE-/VI-: sus ventiladores van rotulados solo con letras). `equipment.js`: `wordRegex`
    (además de `codeRegex`) = prefijo + **guion obligatorio** + 2-8 mayúsculas, sin cifras ni tramos detrás (`VE-SAN2` y `VI-OCU-2`
    siguen siendo del patrón numérico) → clave «VI-OCU». `parseCode` (a mano): si no casa el patrón numérico, acepta cualquier código
    de letras/cifras con separadores («vi ofi» → «VI-OFI», «CHILLER»; ≤ 24 caracteres, sin tildes); el tipo = lo que va antes del
    primer separador. Riesgo conocido: un texto en mayúsculas tipo «IN-SITU» con un prefijo de la lista contaría como equipo.
    Prueba e2e: «VI-OCU» y «EXTRACTOR VE-SAN» en el PDF de prueba (10 equipos) y alta a mano de «vi ofi».
153. **Equipos que el OCR lee «casi bien»** (captura del usuario en PC, v158: el OCR leyó 1.980 textos en 6 planos pero Equipos solo
    mostró «VE-PCI» y «VI-PCI», cuando hay ~15 VE/VI; sin ver sus planos, se supuso que son «VE-PCI-01…» mal leídos). `equipment.js`:
    el número admite «O» por cero y «l» por uno (`NUM`, `fixDigits`; exige al menos una cifra real); entre la palabra y el número
    vale un espacio («VE-PCI 01»); si un código de solo letras acaba su texto y hay un número suelto justo a su derecha en la misma
    línea (`numberAfter`, cajas 0-1 corregidas con la proporción de la hoja), se juntan («VE-PCI» + «03» → VE-PCI-3). El nombre
    mostrado lleva el número corregido y guion («VE-PCI-02»). La expresión de solo letras ya no casa si detrás viene un número
    (con espacio u O/l). Prueba e2e con los tres casos (13 equipos). **Si el usuario sigue viendo pocos**: pedirle que busque «PCI» en
    Planos (los resultados muestran cómo leyó el OCR cada rótulo) y ajustar con esos textos.
154. **OCR: los códigos sin cifras se tiraban como ruido** (el usuario subió dos planos reales: `ML2-CML-2L2-C-010-SBUE-IMVES-DIS-PL-7012-02`
    y `…-7002-02`, A1 2384×1684 pt, Metro de Lima L2, AutoCAD con rótulos SHX; **no están en el repo**). Sus equipos van
    rotulados «VE-PCI», «VI-PCI», «VI-OCU», «VE-OCU», «VE-BAS», «VE-SAN1»: el texto del PDF no los tiene (solo SP-01, cotas, locales),
    solo el OCR. Dos causas en `useful` (`ocr.js`): (1) sin cifras ni palabra de ≥ 4 letras se descartaba → nueva regla `DASH_CODE`
    (mayúsculas + guion + 2-8 mayúsculas); (2) Tesseract leía «VI—PCI» bien pero con confianza 45 < 60 → con forma de código basta
    `MIN_CONF_CODE` = 30. Resultado con sus planos: de 1 equipo a 6 (VI-OCU, VE-SAN1, VE-OCU, VE-BAS / VE-PCI, VI-PCI), ~20 s por plano
    en el contenedor. **Hay que volver a reconocer** los planos ya hechos (Equipos › OCR › «Volver a reconocer todos», nº 151).
    Método de diagnóstico (scripts en el scratchpad, no en el repo): `pdftoppm` para ver el plano, `ocrSheet` en Playwright con el PDF
    real y registrar temporalmente lo que `useful` descarta (texto + confianza). Prueba e2e: «VI-PCI» dibujado en el PDF del OCR.
155. **Equipos en tiempo real durante el OCR** (petición del usuario con captura: «que la lista se actualice conforme vaya
    encontrando»). `ocrSheet(…, { onPartial })` entrega lo encontrado tras cada franja; `drain` lo guarda como resultado parcial
    (`saveOcr(sheet, items, true)` → `{ …, partial: true }` en la misma clave `…:ocr`) como mucho cada `PARTIAL_EVERY` (3 s) y emite
    `obraplan:ocr { sheetId, partial: true }`. `ocrDone` ya no cuenta un parcial como reconocido (si se cancela, el plano queda
    pendiente y lo leído sigue sirviendo para buscar). El visor ignora los avisos parciales (solo se recarga al terminar el plano).
    Equipos (`renderEquipment`): `refresh()` recarga `loadItems` y repinta sin la entrada animada (`.eq-live`), conservando el foco y
    el cursor del buscador; los equipos nuevos llevan `.eq-new` (brillo 1,6 s). Con el plano real del usuario (7002-02): 7 avisos en
    21 s. Prueba e2e «OCR desde Equipos…» (la lista se completa sin recargar `#eq-body`; un parcial no cuenta como hecho).
156. **Corregir el nombre de un equipo** (misma petición: «editar los nombres por si el OCR se equivocó»). Ficha (`openEquipDialog`):
    campo «Nombre del equipo» (`#eq-code`, se guarda al salir del campo o con Intro) → `doc.alias` (validado con `parseCode`; si es
    igual al leído se borra). `loadItems`: con alias el equipo se muestra con ese nombre y tipo (`readAs` = como se leyó, aviso
    «Corregido a mano. En el plano se leyó «…»» + «Volver al leído»); si coincide con otro equipo de la lista **se juntan** (gana el
    que tiene datos, luego el que ya se llamaba así; planos juntados por hoja). `doc.display` guarda siempre el nombre leído.
    `openEquipByKey` (visor) también usa el alias. Prueba e2e en `equipment.test.mjs` (renombrar, juntar con otro del mismo plano →
    «1 plano», recargar, volver al leído).

157. **Mover y copiar planos a otra carpeta** (captura del usuario: el mismo plano salía en VENTILACION y en la raíz, y pidió
    que «mover» lo quite de la carpeta original y «copiar» deje el original y cree otro). Antes solo se podía cambiar la
    carpeta dentro de «Editar plano» (escondido), así que lo más probable es que lo hubiera subido dos veces. Ahora el ⋮ de
    cada plano o documento (`sheetActions` en `views/plans.js`) abre una hoja de acciones: Abrir, **Mover a otra carpeta**,
    **Copiar a otra carpeta**, Renombrar y versiones (`editSheet`) / Renombrar, páginas y separar (`docDialog`) y Mover a la
    papelera. `moveCopyDialog(ctx, páginas, 'move'|'copy')` usa `folderPickerHTML` (también «Nueva subcarpeta»): mover cambia
    `folder` de todas las páginas (aviso con «Deshacer»; a la misma carpeta, error en el diálogo); copiar (`copySheets`) crea
    planos con id nuevo (`copiedFrom`; documento → `docId` nuevo), nombre editable y, si se marca, copia las anotaciones,
    mediciones y enlaces (no fotos ni adjuntos, cuyos archivos son del original; las tareas se quedan en el original). La copia
    **comparte** imagen, miniatura, PDF y versiones: `fileInUse(ctx, campo, id, plano, versión)` hace que `deleteVersionFiles`
    y `releasePdf` no borren un archivo que use otro plano (antes la imagen y la miniatura se borraban siempre). Tras mover o
    copiar se despliega la carpeta de destino (`revealFolder`). Iconos nuevos `folderMove` y `copy`. Prueba e2e
    `tests/e2e/plansmove.test.mjs` (teléfono y PC).

158. **Quitar lecturas equivocadas de Equipos** (captura del usuario: «UI-1» era una mala lectura del OCR, el correcto salía más abajo,
    y solo se podían eliminar los añadidos a mano). Ficha (`openEquipDialog`): en los equipos encontrados en los planos, botón
    «Quitar de la lista (lectura equivocada)» (`[data-discard]`, con confirmación) → `doc.dismissed = fecha` en el almacén `equipment`
    (no `trashedAt`: un documento en la papelera se ignora y el código volvería a salir al leer el plano). `loadItems` los aparta en
    `items.dismissed` antes de juntar alias; el visor (`mountEquipLayer`) y `openEquipByKey` tampoco los muestran; el CSV no los lleva.
    Al final de la lista, «N lecturas descartadas · Ver y recuperar» → `dismissedDialog` con «Recuperar» (`dismissed: null`). Los
    añadidos a mano siguen con «Eliminar este equipo». Prueba e2e en `equipment.test.mjs` (quitar, recargar, recuperar).

159. **Tocar para enfocar en la cámara** (petición del usuario: «no me permite enfocar»). `camera.js`: al abrir cada cámara se leen
    `getCapabilities().focusMode/exposureMode` y `getSupportedConstraints().pointsOfInterest` (`focus`) y se pone `focusMode:
    'continuous'` si existe. Un toque o clic corto sobre la imagen (`video`, < 12 px y < 600 ms, un dedo) → `focusAt`: punto 0-1
    dentro de la imagen visible (`.camera-grid`, que `fitGrid` ajusta a la imagen con bandas) corregido con el zoom digital →
    `applyConstraints({ advanced: [{ pointsOfInterest, focusMode: 'single-shot' | 'continuous', exposureMode }] })` (si falla, solo el
    punto); cuadro amarillo `.camera-focus` que se cierra; sin soporte, aviso «Esta cámara enfoca sola…». Queda enfocada ahí hasta otro
    toque o al reabrir la cámara (cambiar de cámara/modo vuelve a `continuous`). **Arreglo de paso**: deslizar Foto ↔ Vídeo nunca
    funcionaba con un dedo (`fingers.size` aún vale 1 en el `pointerup` del vídeo, que va antes que el del contenedor) → `> 1`.
    Prueba e2e en `camera.test.mjs` (teléfono y PC, con capacidades de enfoque simuladas). **Confirmar en su Samsung** que Chrome
    acepta `pointsOfInterest` (en Android suele funcionar; si solo sale el aviso, el navegador no da control del enfoque).

160. **Deslizar entre los planos de una carpeta y sin renombrar por el cajetín** (petición del usuario). `js/plans/sheetnav.js`:
    `folderSequence(ctx, plano)` (desde la v184 `projectSequence`, nº 179) = planos de su carpeta en el orden de la lista (`ctx.sheets`, por nombre; las páginas de un
    documento seguidas) y `goToNeighbor(ctx, plano, dir)` → `location.replace` (Atrás vuelve a Planos, no recorre lo visto) con
    `html[data-nav-next]` = `push`/`pop`, que `navigate.transition` de `app.js` usa una vez como tipo de transición. Visor
    (`viewer.js`): en `endPointer`, un arrastre **táctil** de un dedo (`g.touch`, `g.t0`; no tras un pellizco) con el plano sin ampliar
    (`state.scale ≤ fitScale·1,08`), en modo `view`, > 70 px en horizontal, < 700 ms → `swipeSheet(±1)`; en los extremos, aviso
    «Es el último/primer plano de esta carpeta» y `fit()`. PC: ← → y Re Pág/Av Pág (`sheetKeys`, sin diálogos, selección ni anotar).
    **Trampa**: `#view` no se sustituye entre pantallas, así que `view.isConnected` no sirve para soltar un `keydown` de un plano
    anterior (se acumulaban y navegaban desde el plano viejo): se usa `canvas.isConnected`. **Cajetín**: fuera la casilla de Subir
    planos, `titleBlockProposals/titleBlockDialog` y `js/plans/titleblock.js` (nº 133). Pruebas e2e «visor: deslizar…» en
    `viewer.test.mjs` (teléfono con toques CDP y PC con teclado) y la de subir varios planos, que ahora comprueba que no sale ninguna
    ventana y conservan su nombre.

161. **Equipos a mano con espacios en el código y ubicar un equipo en un plano** (captura del usuario: «UI-2. 04/1» daba «Escribe un
    código…»; pidió poder «linkearlos» después de añadirlos). `parseCode` (`plans/equipment.js`) quita los espacios junto a `. / - _` y
    los guiones largos antes de leer el código, y junta separadores repetidos («UI-2..4» → «UI-2.4»). **Ubicar**: `doc.pins = [{
    sheetId, x, y }]` (uno por plano) en el almacén `equipment`. Ficha (`openEquipDialog`): «Ubicar en un plano» (`[data-pin-add]`) →
    `pickSheetForEquip` (planos por carpeta, buscador si > 8) → `#/p/:id/plans/<plano>?placeEquip=<clave>&equipName=<nombre>`; en el
    visor, modo `placeequip` (pista «Toca el plano donde está X» con Cancelar; al salir del modo se limpia la dirección) → toque →
    `placeEquipPin` y aviso con «Ver ficha». `loadItems` añade los pins a `places` (`pin`, `manualOnly` si ese plano no tiene el código
    escrito); «En los planos» muestra «ubicado a mano» con enlace `?equip=<clave>` (el visor centra y hace parpadear la etiqueta) y ✕
    para quitarla (`[data-pin-del]`). «Eliminar» (a mano) y «Quitar de la lista» (leídos) miran solo los sitios leídos del plano.
    Visor: `mountEquipLayer` dibuja además `.equip-pin` (etiqueta verde con el código sobre un punto, escala con `--inv`), devuelve
    `at` (zona de toque más amplia para las etiquetas), `refresh` y `pinOf`. `openEquipByKey` usa ahora `loadItems` (encuentra también
    los añadidos a mano, alias y juntados). Prueba e2e en `equipment.test.mjs` (teléfono y PC: alta de «UI-2. 04/1», ubicar en M-02,
    tocar la etiqueta abre la ficha, el enlace centra, quitar la ubicación).

162. **Volver a la ficha del equipo al salir del plano** (captura del usuario: desde «En los planos» de la ficha abría un plano y al
    volver quería la misma ficha). `openEquipDialog`: si la ficha se abrió en la pantalla Equipos (`fromList`), los enlaces
    `[data-go-plan]` hacen `history.replaceState(null, '', '#/p/:id/equipment?open=<clave>')` (la entrada actual, que era la de la
    ficha) y luego van al plano con `&back=<esa dirección>`. Atrás del teléfono vuelve a esa entrada → `renderEquipment(view, ctx,
    params)` (ahora recibe los parámetros desde `app.js`) ve `open`, limpia la dirección, centra la fila y reabre la ficha. En el
    visor, `?back=` (solo si es de este proyecto) hace que la ← (`#viewer-back`, `viewertpl.js` recibe `backHref`) llame a
    `history.back()`; `goToNeighbor` (`sheetnav.js`) conserva `back` al deslizar entre planos. Estado `null` en el `replaceState`
    para que `trackOverlay` no tome esa entrada por la de una capa cerrada y la salte. Prueba e2e en `equipment.test.mjs` (teléfono
    con `goBack` y PC con la ←).

163. **Botones del pie de las ventanas con texto largo** (captura del usuario: «Eliminar definitivamente» se salía del botón en la
    Papelera). `.modal-foot .btn` (bloque final de `styles.css`): `white-space: normal`, centrado y `min-width: 0` → el texto pasa a
    dos líneas. Además, `confirmDialog` pone `btn-danger` al botón de aceptar, pero el degradado de `.btn-primary` (y en el inicio las
    reglas `html[data-theme] body.home-screen .btn-primary`) lo pintaba del color del tema → `#modal-root .btn-primary.btn-danger`
    rojo. Prueba e2e en `app.test.mjs` (teléfono y PC: cabe dentro de la ventana y es rojo).

164. **Equipos a Excel (.xlsx)** (petición del usuario: «exportar los datos de los equipos en .XLSX para una rápida compatibilidad»;
    primera de las pruebas tras el respaldo de la v168). `js/core/xlsx.js` → `buildXlsx([{ name, columns: [{ header, width, wrap }],
    rows }], { title })`: Office Open XML mínimo (content types, rels, docProps, workbook con `_xlnm._FilterDatabase`, estilos:
    cabecera blanca en negrita sobre azul `#1F4E79`, fecha `dd/mm/yyyy hh:mm`, texto con saltos, enteros centrados), textos en línea
    (`inlineStr`, escapados y sin caracteres de control), fechas como número de serie, fila 1 fija, filtro y anchos; hojas de ≤ 31
    caracteres sin repetir. `js/core/zip.js` (`storeZip`, `crc32Bytes`, `CRC_TABLE`, `dosTime`) lo comparte con la copia de seguridad
    (`devicebackup.js` ya no tiene su propia tabla CRC). Equipos: el botón «CSV» pasa a **«Excel»** (`#eq-xlsx`) →
    `equipmentWorkbook(ctx, items)`: hoja «Equipos» (13 columnas: código, tipo, estado, descripción, notas, nº de planos, planos con
    «(ubicado a mano)», ubicado a mano Sí/No, fotos, origen, leído como, actualizado, por) y «Resumen» (tipo × estado + TOTAL);
    archivo `Equipos-<código>-AAAA-MM-DD.xlsx`. Comprobado abriéndolo con openpyxl y LibreOffice (acentos, «&», comillas, saltos de
    línea, fechas, cabecera fija y filtros). Prueba e2e en `equipment.test.mjs` (teléfono y PC; lee el zip y comprueba las hojas).
    `buildXlsx` sirve para exportar otras listas (tareas, mediciones…) si se pide.

165. **Puntitos de los planos y deslizamiento fluido** (captura del usuario: puntitos encima del nombre, uno por plano, y «la animación
    está un poco rara»). `sheetnav.js` → `createSheetSwipe({ ctx, sheet, canvas, stage, dots, onEdge })` sustituye a `goToNeighbor`:
    **carrusel** — en `pointermove` del visor, el primer movimiento de un dedo con el plano sin ampliar, en modo `view`, sin pin de
    tarea, con > 1 plano en la carpeta y más horizontal que vertical pasa a `gesture.type = 'swipe'` (`begin/move/end` con
    `e.timeStamp`): la `.stage` se mueve con la propiedad CSS **`translate`** (no toca `transform` ni `state`) y el vecino asoma en
    `.sheet-peek` (div con la miniatura de fondo + `<img>` del plano entero, ajustado como `fit()`: 95 %, centrado) a `ancho + 28 px`.
    Al soltar: pasa si |dx| > 28 % del ancho o gesto rápido (> 0,35 px/ms y > 24 px); la duración sale de la velocidad (170-320 ms);
    si no, vuelve con muelle. En el primero/último, efecto goma y el aviso de antes. Un segundo dedo cancela (`swipe.cancel()` en
    `pointerdown`); volver a coger el plano mientras regresa sigue desde donde está (`epoch`). Al terminar, `goToSheet` pone
    `html[data-nav-next="sheet"]` y `navigate.transition` (`app.js`) cambia **sin View Transition** con `data-nav="sheet"` durante el
    pintado y `markEntered` antes de quitarlo: el plano nuevo aparece justo donde estaba el vecino (sin parpadeo; comprobado con
    `Page.startScreencast`). La barra del visor no repite su entrada (`#view-rail.intro-off`, se quita al plegarla/desplegarla) ni
    el chip del nombre (`#view.entered .sheet-title-chip`). Teclado (← → Re Pág/Av Pág) y puntitos usan `swipe.go({ dir | index })`
    con la misma animación. **Puntitos** (quitados en la v185, nº 180) `#sheet-dots` dentro de `#sheet-title-chip` (encima, `bottom: 100% + 10px`; se ocultan con
    él): `dotsHTML(n, i)`, máximo 9 (ventana que se desplaza, los de los bordes más pequeños `.md/.sm`), el actual es una pastilla;
    cambian al soltar; tocar uno abre ese plano. Prueba e2e «visor: deslizar…» ampliada (puntitos, asomar y volver, tocar puntito).

166. **Sin destello al deslizar entre planos** (el usuario, v170: «el parpadeo no, incluso ha empeorado»). Causa: `renderViewer` hacía
    el primer `fit()` al final, tras cargar fotos y anotaciones y un `requestAnimationFrame`; entretanto se pintaba la `.stage` a
    escala 1 (un plano de 6000 px llenaba la pantalla de blanco con trazos). Con la View Transition de antes quedaba tapado; sin ella
    (nº 165) se veía. Ahora `fit()` se llama justo al crear el viewport (antes de cualquier `await`). Para reproducirlo: plano grande
    (6000×4200), tema oscuro y `Emulation.setCPUThrottlingRate 4` + `Page.startScreencast` (un fotograma con luminancia de ~214
    frente a ~100); con planos pequeños y sin ralentizar no se ve. Prueba e2e en «visor: deslizar…» (transformación del `#stage` nuevo
    en cuanto aparece; falla sin el arreglo).

167. **Pasar de plano con menos espera** (el usuario, v171: «aún veo un poco de retardo»). Medido con el proyecto de prueba
    (`scripts/proyecto-prueba/out/…zip` restaurado con `restoreFromZip`) y la CPU ×4: de soltar a plano nuevo ~305 ms → ~170-190 ms.
    (1) `route()` reutiliza `current.ctx` si `data-nav="sheet"` y es el mismo proyecto (no relee planos, tareas y anotaciones de
    IndexedDB); (2) la animación de pasada dura 140-260 ms (antes 170-320) con curva de frenada `cubic-bezier(.1,.75,.2,1)` y
    `animate(..., upTo = 0.8)` abre el plano siguiente al 80 % del tiempo, cuando ya está prácticamente en su sitio (sin salto en
    la grabación); `animate` ya no espera un `requestAnimationFrame` antes de mover; (3) el visor dibuja los pines de tareas antes
    de cargar fotos y anotaciones (`drawPins()` al empezar «Estado inicial»). Lo que queda es el propio deslizamiento.

168. **Animación de pasar de plano fija en 250 ms** (pedido del usuario tras el nº 167): `PASS_MS` en `sheetnav.js` para el
    deslizamiento, el teclado y los puntitos (ya no depende de la velocidad del dedo); se sigue abriendo el plano al 80 % del tiempo.

169. **Equipos por carpeta principal y lista general** (petición del usuario). `views/equipment.js`: pestañas `.eq-folders` arriba
    («Todo el proyecto» + una por carpeta principal con equipos, `folderTabs`; carpeta principal = primer tramo de
    `normPath(sheet.folder)`, planos sueltos → «Sin carpeta» `ROOT = '/'`, al final). Solo salen si hay alguna carpeta. Un equipo
    está en una carpeta si alguno de sus sitios (`places`, también los ubicados a mano) es de un plano de esa carpeta; los añadidos a
    mano sin plano solo están en la general. `inFolder(items, f)` da copias con solo los planos de esa carpeta (filas «1 plano»); la
    ficha recibe el equipo completo. Estados, barra, búsqueda y subtítulo («Ventilación · N equipos…») sobre la carpeta elegida; en
    la general cada fila dice sus carpetas. Se recuerda por proyecto en `sessionStorage obraplan.equipFolder.<pid>`. Excel: lo que
    se ve (archivo `Equipos-<código>-<carpeta>-fecha.xlsx`), columna «Carpeta» y, en la general con > 1 carpeta, hoja «Por carpeta».
    Icono `folder` nuevo. Prueba e2e en `equipment.test.mjs` (teléfono y PC).

170. **Desplegable de carpetas y subcarpetas en Equipos** (captura del usuario: prefería un menú a las pestañas del nº 169).
    `.eq-folder-btn` («CARPETA» + la elegida con su ruta «Estación 03 › Ventilación», nº de equipos y ▾) abre `folderMenu`: panel con el
    cristal del selector de planos (`.sheet-picker-wrap.eqf-wrap` > `.sheet-picker.eqf-menu`, `trackOverlay`, Esc), «Todo el proyecto»
    y el árbol `folderTree(items)` (cada carpeta con equipos y todas sus superiores, en orden y con sangría `--d`; «Sin carpeta» al
    final; buscador si > 8). `state.folder` = ruta completa; elegir una carpeta incluye sus subcarpetas (`inside`). En la lista
    general cada fila dice sus carpetas principales; el Excel pone la ruta completa en «Carpeta» y la hoja «Por carpeta» es el árbol.

171. **Excel de Equipos con carpeta y subcarpetas en columnas separadas** (captura del usuario: «Estación 03 › Ventilación» en una
    celda). `equipmentWorkbook`: tantas columnas como niveles haya en los equipos exportados (`levels`; «Carpeta», «Subcarpeta»,
    «Subcarpeta 2»…); un equipo en varias carpetas lleva una línea por carpeta en cada columna, alineadas (vacía si esa ruta no
    llega a ese nivel). La hoja «Por carpeta» usa las mismas columnas (con las carpetas superiores repetidas para poder filtrar).
    Ojo en las pruebas: `buildXlsx` no escribe las celdas vacías; leer las celdas por su referencia `r="D2"`.

172. **Equipos por carpeta, OCR arriba y sin recargas en plena subida** (captura del usuario, proyecto del Metro con
    «Estación 03/Ventilación»…). (a) **Cada carpeta tiene sus propios equipos**: el mismo código escrito en planos de carpetas
    distintas (ruta completa de `sheet.folder`; `scopeOf(sheet)` en `plans/equipment.js`, '/' = sin carpeta) son equipos
    distintos. Documentos del almacén `equipment` con `scope`; `equipDocs` los indexa por `equipId(key, scope)` («UMA-1@Estación
    03/Ventilación»; `splitEquipId`). `loadItems` parte cada código encontrado por carpeta (`item.scope`, `item.id`, `scopes`);
    un documento antiguo sin `scope` vale para todas (`shared`) hasta el primer cambio: `saveItem` lo **reparte** (copia con
    los datos de antes para cada otra carpeta, filtrando `pins` por carpeta, y el original pasa a esta carpeta). Si un código
    solo está en una carpeta, el documento antiguo se adopta poniéndole `scope`. Documentos de una carpeta donde ya no está el
    código (plano movido) pasan a un equipo del mismo código sin datos. Una foto solo se borra del dispositivo si ningún otro
    documento la usa (las copias comparten archivos). Alias y juntar (nº 156) solo dentro de la misma carpeta. Filas con la
    ruta de su carpeta en la lista general (o si el código se repite dentro de la carpeta elegida); la ficha la muestra junto
    al tipo. Ids en `data-eq`, `?open=`, `?equip=`, `placeEquip=` y `data-restore`; `openEquipByKey(ctx, clave, plano)` prefiere
    el de la carpeta de ese plano. (b) Botón **OCR** (`#eq-ocr`) en la barra de arriba de Equipos (antes al final de la lista).
    (c) **Recarga por versión nueva**: al volver del selector de archivos (`visibilitychange` → `reg.update()`) se instalaba la
    versión nueva y `controllerchange` recargaba la app en plena subida (se veía un momento la versión anterior y la subida se
    cortaba). `progressToast` lleva la cuenta de trabajos (`appBusy()` en `ui.js`) y `reloadIfIdle` (`app.js`) espera a que
    terminen (máx. 15 min). Pruebas e2e en `equipment.test.mjs` y `offline.test.mjs` (teléfono y PC; la de la recarga falla sin
    el arreglo). Ojo: la causa del punto (c) es una deducción (no se reprodujo en el emulador sin versión nueva).

173. **El estado antiguo de un equipo ya no pasa a otras carpetas** (captura del usuario: Estación 02 › Aire acondicionado salía con
    13 «Instalado» que nunca marcó, por lo marcado en la Estación 03 con los mismos códigos). En la v177 un documento sin `scope`
    (anterior al nº 172) valía para todas las carpetas hasta tocarlo. Ahora es de **una sola** (`ownerScope` en
    `views/equipment.js`): la del plano donde se ubicó a mano (`pins`); si no, la única cuyos planos con ese código ya estaban
    subidos (`uploadedAt || createdAt`) cuando se creó el documento; si no, la subida primero. En las demás el equipo empieza sin
    datos (Pendiente); al guardar, el documento toma su `scope`. Ya no se reparten copias (`saveItem` simplificado, sin `shared`).
    Las copias que hizo la v177 al repartir (`splitCopies`: con `scope`, sin tocar desde que se crearon y guardadas < 3 s antes del
    cambio del original) se ignoran y se borran. Prueba e2e en `equipment.test.mjs` (teléfono y PC). Si alguna carpeta quedó mal
    elegida (p. ej. las dos estaciones subidas antes de marcar), se corrige cambiando el estado a mano.

174. **Descargar las fotos de los equipos en carpetas** (petición del usuario). Botón **«Fotos»** (`#eq-photos`, icono `camera`) en la
    barra de Equipos → `.zip` `Fotos-equipos-<código>[-<carpeta>]-AAAA-MM-DD.zip` con lo que se ve (todo el proyecto o la carpeta
    elegida): `equipmentPhotoEntries(items)` = `<Carpeta>/<Subcarpeta>/<equipo>/<equipo>_01.jpg` (ruta de `it.scope`; sin carpeta o
    añadido a mano sin plano → «Sin carpeta»), fotos y vídeos en el orden de la ficha, extensión por tipo (`MEDIA_EXT`) o por el
    nombre del archivo; `pathSafe` cambia `\ / : * ? " < > |` por «-» y conserva tildes y espacios («UI-3.11/2» → «UI-3.11-2»);
    dos equipos con el mismo nombre en la misma carpeta → «(2)». Avance con `progressToast`. El zip se monta con trozos de Blob
    sin cargar las fotos en memoria: **`blobZip(entries, onProgress)`** en `js/core/zip.js` (sacado de `devicebackup.js`, que ahora
    lo usa para la copia). Nombres en UTF-8 (bit 11). Prueba e2e en `equipment.test.mjs` (teléfono y PC: rutas, contenido, CRC y
    filtro por carpeta).

175. **Botones de Equipos con nombre claro** (captura del usuario): `#eq-ocr` dice «Buscar con OCR» (antes «OCR») y `#eq-photos`
    «Descargar fotos» (antes «Fotos»). Caben sin cortarse en el teléfono (Pixel 7) y en PC.

176. **«Limpiar todo» en Equipos › Tipos** (captura del usuario). Botón rojo a la izquierda del pie de la ventana
    (`[data-clear]`, `.eq-prefix-clear`, desactivado con la lista vacía) que deja la lista de prefijos **vacía** con
    «Deshacer» en el mensaje (`[data-undo-clear]`). La lista vacía ya vale: `equipPrefixes()` ya no vuelve a la de serie si
    está vacía y `setEquipPrefixes([])` guarda `remove` = todos los de serie; sin prefijos no se busca ningún equipo (quedan los
    que tienen datos o se añadieron a mano) y la ventana lo explica (`.eq-prefix-empty`). Se quitó «Tiene que quedar al menos un
    prefijo». «Volver a los de siempre» sigue igual. Prueba e2e en `equipment.test.mjs`.

177. **La app se volvía lenta tras horas de uso con fotos** (informe del usuario: 2 h en obra sin conexión haciendo fotos en alta
    resolución). Causa principal: las escuchas globales (`keydown`, `fullscreenchange`, `hashchange`, `obraplan:ocr`) del visor de
    planos (`viewerkeys.js`, `viewerfocus.js`, `viewer.js`), la cámara, el visor de fotos, el selector de planos y Equipos solo se
    soltaban «al llegar la siguiente tecla» y mirando `#view` (que nunca sale de la página): en el móvil no llegan teclas, así que
    **cada plano abierto y cada sesión de cámara (con sus fotos en memoria) quedaba retenido para siempre**. Ahora
    `listenWhile(ancla, destino, tipo, fn)` (`ui.js`) las suelta sola cuando el ancla (lienzo del plano, capa de la cámara, ventana…)
    sale de la página (MutationObserver sobre `body` solo mientras haya alguna, revisión 400 ms después); `listenerCount()` para las
    pruebas. **Regla: toda escucha en `document`/`window` de una pantalla o capa va con `listenWhile`.** De paso, «solo el plano»
    en el teléfono ya sale de la pantalla completa al cambiar de pantalla (antes nunca). **Miniaturas**: `thumbUrl(id)` (`db.js`) =
    JPEG de 360 px guardado en `meta` (`thumb:v1:<id>`, por dispositivo, no se sincroniza ni va en copias; se crea al guardar la foto
    con `storeThumb` desde `savePhotos` o, para fotos antiguas, la primera vez que se pide, de una en una); `deleteFile` y
    `removeProjectLocal` la borran. Lo usan `mediaList` (ficha de tarea, partes, equipos) y la Papelera; los visores siguen abriendo la
    foto entera. Lienzos de `resizeImage`, `thumbFrom` y el sello de fecha se vacían (`width = 0`) tras usarlos. **SW**: una petición
    sin cabecera en 20 s (`NET_GIVE_UP`) se aborta (antes, con red que no contesta, quedaban colgadas). Prueba e2e
    `tests/e2e/memory.test.mjs` (teléfono y PC: 6 planos, 3 cámaras y visor de fotos → 0 escuchas al salir; miniaturas 360 px).
    No se pudo medir la memoria real del Samsung: **confirmar con él** que tras una jornada de fotos ya no se ralentiza.

178. **Descargar y anotar las fotos de un equipo** (captura del usuario: el visor de fotos de la ficha del equipo solo tenía zoom).
    `openEquipPhoto(ctx, item, fileId, index, editable, isVid)` en `views/equipment.js`: barra `.pv-info .pv-actions` con
    **«Descargar»** (original de `fileBlob`, nombre ASCII `<equipo>_NN.<ext>` con `fileSafe`, extensión por tipo o por nombre) y
    **«✎ Anotar foto»** (si se puede editar y no es vídeo) → `openPhotoAnnotator` y vuelve a abrir el visor. Si la foto tiene
    anotaciones salen «Con anotaciones» (`flattenAnnotatedPhoto(container)` en `photoannotate.js`: copia el `svg.markups` sin las
    capas de borrador/selección, lo dibuja sobre la foto en un lienzo a la resolución original → JPEG 0,92, `<equipo>_NN_anotada.jpg`)
    y «Original». Los botones se pintan antes de montar la foto (si la barra aparece después, la foto queda encajada sin ella).
    **Arreglo de paso** en `mountAnnotatedPhoto`: `fit()` medía con `getBoundingClientRect`, que durante la animación de entrada de
    la ventana (zoom) es más pequeño → la foto quedaba desplazada en todos los visores; ahora usa `clientWidth/clientHeight`.
    Prueba e2e en `equipment.test.mjs` (teléfono y PC: descarga original, anotar con un trazo, descarga con el trazo en los píxeles).

179. **Deslizar por todos los planos del proyecto** (petición del usuario: «ya no solo por la carpeta»). `sheetnav.js`:
    `projectSequence(ctx)` sustituye a `folderSequence` = orden de la lista de Planos (en cada carpeta, primero sus subcarpetas
    —`childFolders`, orden de `allFolders`— y luego sus planos con `sheetsIn`; al final los planos sin carpeta; páginas de un
    documento seguidas). Carrusel, teclado y puntitos (ventana de 9) usan esa lista; aviso «Es el último/primer plano del
    proyecto». Prueba e2e «visor: deslizar…» en `viewer.test.mjs` (de la subcarpeta a la carpeta y aviso en el último plano).

180. **Sin puntitos en el visor de planos** (captura del usuario: «ya no son necesarios»). Fuera `#sheet-dots` de `viewertpl.js`,
    `dotsHTML`/`MAX_DOTS` y el parámetro `dots` de `createSheetSwipe` (`sheetnav.js`), su clic en `viewer.js` y los estilos
    `.sheet-dots`/`.sd-dot`. Se pasa de plano deslizando o con ← → / Re Pág / Av Pág en PC. La prueba «visor: deslizar…»
    comprueba que no aparecen.

181. **Equipos a mano con «+ Agregar» en el plano y categorías; sin lectura automática** (petición del usuario). Los equipos ya
    **no se leen del texto de los planos** (ni del OCR): fuera `sheetEquipment/scanEquipment`, los prefijos (`EQUIP_TYPES`,
    «Tipos», `obraplan.equipPrefixes`), las lecturas descartadas, el alias de lecturas y el botón «Buscar con OCR» de Equipos (el
    OCR sigue para buscar texto y citas). **Visor**: botón `#equip-btn` (＋) en `#view-rail`, tras el de tareas, con desplegable
    `#equip-menu` («Agregar»: una fila `[data-equip-cat]` por categoría y `#equip-new-cat` «Nueva categoría…» → `askNewCategory`)
    → modo `placeequip` con `state.placeEquip = { cat }` (aviso «Toca el plano donde está: Tablero») → toque → `newItemDialog`
    (nombre o código, categoría con «＋ Nueva categoría…», descripción) → documento con `cat`, `scope = scopeOf(plano)` y `pins`.
    Si en esa carpeta ya hay uno con la misma clave (`codeKey`: «UMA 01» = «UMA-1»; cualquier otro nombre en mayúsculas sin
    tildes), desde el plano se ubica ese en el punto; desde la lista se avisa. En horizontal el menú se abre hacia abajo.
    **Categorías** (`plans/equipment.js`): `equipCats/setEquipCats/addEquipCat/cleanCat`, por defecto Equipo y Tablero
    (`obraplan.equipCats`, en `SYNCED`); `catOf(doc)` = `doc.cat` o, en documentos antiguos, Tablero si la clave empieza por
    TG/TD/TF/TC y si no Equipo; `catPlural` para los títulos. Equipos › **Categorías** (`categoriesDialog`): añadir y quitar
    (quitar no cambia los elementos que la tienen). **Lista** (`views/equipment.js`): solo los documentos (`loadItems` =
    `itemOf` de cada uno: `id` = id del documento, `places` = sus `pins`, `scope` = el suyo o la carpeta de su primer plano,
    «Sin carpeta» si no tiene), agrupada por categoría, filtros de estado y desplegable de carpetas (nº 170) por `scope`;
    «Añadir» sin plano usa la carpeta elegida. Ficha: nombre (cambia `key` y `display`; no puede repetir uno de la misma
    carpeta), categoría, estado, descripción, notas, fotos, «En los planos» (`?equip=<id>`), «Ubicar en un plano» (si no tenía
    carpeta, pasa a la de ese plano) y «Eliminar» (papelera `trashedAt` con «Deshacer»). Excel: columnas Nombre, Categoría,
    Estado, carpetas…; resumen por categoría. Fotos .zip: `Carpeta/Subcarpeta/<Categorías>/<elemento>/…`. Arreglo de paso:
    `importProject` (db.js) reasigna los `sheetId` de los `pins`. Pruebas `tests/e2e/equipment.test.mjs` reescritas (teléfono y
    PC) y `ocr.test.mjs` sin las partes de Equipos. En horizontal los botones de `#view-rail` pasan a 36 px (con el «+» la columna
    no cabía en 384 px de alto).

182. **El mismo nombre en dos carpetas nunca se mezcla** (queja del usuario: proyecto de estaciones de metro con la misma
    nomenclatura; al crear un equipo con el nombre de otro de otra estación «mezcla o añade la información»). `views/equipment.js`:
    (a) `separateByFolder` (en cola, dentro de `loadItems`): un documento con puntos (`pins`) en planos de otra carpeta (datos
    anteriores o «Ubicar» en otra carpeta) se separa: esos puntos pasan al elemento del mismo `key` de esa carpeta o a uno nuevo
    (Pendiente, sin notas ni fotos); aviso `key: 'equip-split'`. (b) `pickSheetForEquip` solo lista planos de la carpeta del
    elemento (uno «Sin carpeta» puede ir a cualquiera) y `placeEquipPin` rechaza otra carpeta. (c) La capa del visor
    (`mountEquipLayer`) solo dibuja elementos de la carpeta del plano; `openEquipByKey` por nombre solo busca en esa carpeta.
    (d) «Añadir» desde la lista tiene un desplegable **Carpeta** (`[name=folder]`). (e) Desde el plano, un nombre que ya existe en
    la **misma** carpeta ya no se junta en silencio: aviso `.eq-same` y el botón pasa a «Ubicar aquí» (segundo envío = juntar;
    cambiar el nombre lo deshace). (f) Con elementos de varias carpetas a la vista, la lista agrupa por carpeta + categoría
    (`.eq-group[data-scope]`, etiqueta `.eq-group-folder`) y las filas ya no repiten la carpeta. Prueba e2e «el mismo nombre en
    dos estaciones nunca se mezcla» (teléfono y PC). Ojo en pruebas: `modal()` ignora un segundo envío en < 0,5 s.

183. **Sin espacio tras el punto al escribir el nombre de un equipo** (captura del usuario: el teclado Samsung pone un espacio solo
    tras «.», «UI-2.» → «UI-2. 12»). `noSpaceAfterDot(input)` en `views/equipment.js` (campo de «Agregar» y `#eq-code` de la ficha):
    en cada `input` quita los espacios que siguen a `. / - _` conservando el cursor; además `autocorrect="off"`. Prueba e2e en
    «ficha con nombre…» (`pressSequentially('UI-2. 04/ 1')` → «UI-2.04/1»).

184. **Sin el aviso fugaz al subir planos** (vídeo del usuario subiendo 6 PDF: en cada uno salía «comprobando páginas…» y el bloque
    «⚠ Si este PDF tiene varios planos» y se borraba enseguida). `uploadDialog` (`views/plans.js`): las páginas se cuentan sin
    mostrar nada (`counts`, promesas de `pdfPageCount`) y la pregunta `.pdf-choice` («Este PDF contiene N planos») solo se pinta si
    hay más de una; si no se pueden contar, se sube separado sin preguntar (sustituye a lo del nº 34 de preguntar a todos).
    «Subir» espera a los recuentos pendientes y no sube si un PDF de varias páginas no tiene opción elegida. Fuera el texto
    «comprobando páginas…» y la leyenda genérica. Prueba e2e en `app.test.mjs` (teléfono y PC; falla sin el arreglo).

185. **«Agregar plano» en carpetas vacías, ventanas opacas y toques que atraviesan** (captura del usuario). (a) Carpeta vacía
    abierta en Planos: `.folder-empty` con «Carpeta vacía.» y botón `[data-upload-here=<ruta>]` («Agregar plano», clase `write`) →
    `pickAndUpload(ruta)`. (b) Bloque final de `styles.css` (nº 185): `--pane-bg`/`--pane-bg-strong` = `var(--surface)` y fondo
    sólido sin `backdrop-filter` en `.app-menu, .viewer-pop, .sheet-picker, .flyout, .fab-menu button, .modal, .pv-panel,
    .tut-card` y, en el móvil, `.sidebar` y `.drawer` (sustituye el cristal transparente del nº 76 en las capas); fondos de detrás
    más oscuros (`.modal-backdrop` .45, `.drawer-scrim` .38). (c) **Toques que atraviesan** (`ui.js`, junto a `trackOverlay`):
    mientras una ventana se cierra lleva `inert` y Chrome manda el toque a lo de debajo; y el toque que cierra un menú acababa en
    un «clic» debajo. Escuchas en captura en `window`: se descarta el toque que cae **encima** de una ventana que se está cerrando
    (`overClosing`: rectángulo de `.modal`, `.drawer`, `.app-menu`, `.sheet-picker` con `.closing`; p. ej. doble toque en
    «Guardar») y el «clic» de un toque **durante el cual se cerró una capa** (`closeSeq`, que sube en `releaseOverlay` salvo si ya
    se cerraba con animación, o empezó a cerrarse una: `closingAtDown`) si termina fuera de las capas abiertas. Solo toques/ratón
    (`tapping`; `el.click()` y teclado no), nunca en `#toast-root`. Una primera versión con un margen fijo de 320 ms tras cada
    cierre rompía 22 pruebas (bloqueaba toques legítimos): no volver a eso. Pruebas e2e en `app.test.mjs` (teléfono y PC).

186. **Subir planos más sencillo y «Recortar» dentro del grupo de dibujo** (captura del usuario). (a) `uploadDialog`
    (`views/plans.js`): fuera el selector de carpeta, «Nueva subcarpeta», la casilla del OCR y el texto; queda la lista de archivos
    (con la pregunta de varias páginas del nº 184) y una línea `.upload-dest` «Se suben a <carpeta>» (la carpeta desde la que se
    sube: ⋮ «Subir planos aquí», «Agregar plano» de una carpeta vacía; el + y arrastrar suben a la raíz). El OCR automático
    (`ocrIfNeeded`) se aplica **siempre**, también a versiones nuevas; fuera `obraplan.autoOcr` (y de `SYNCED`). (b) La herramienta
    `clip` (nº 29) pasa del botón suelto de la barra de anotar al desplegable `draw` (`RAIL_GROUPS` de `viewer.js` y `railGroup` de
    `viewertpl.js`: lápiz, rotulador, zona, recortar, borrador); no queda como herramienta por defecto del grupo (el botón del grupo
    no la reactiva). La primera vez que se activa sale el tutorial `recortar` (`openTutorial`, aunque los automáticos estén
    apagados) que avisa de que es **experimental**; también está en ⚙ › Tutoriales. Pista «Experimental · …». Prueba e2e
    «anotar: «Recortar resaltado» va dentro del grupo…» (`viewer.test.mjs`, teléfono y PC) y la del nº 185 comprueba la ventana sencilla.

187. **Ejemplo animado en el tutorial de Recortar** (petición del usuario: «una serie de imágenes que simulen un vídeo»). Nuevo
    `js/core/tutdemos.js` → `CLIP_DEMO`: 6 fotogramas SVG dibujados por código (resaltado que se pasa del ducto, elegir Recortar en
    el desplegable del lápiz, aparece el recuadro, se ajusta sobre lo que sobra, «Borrar dentro», resultado) con un pie numerado y
    una barra de avance; solo CSS (`.tut-demo-frame`, `@keyframes tut-demo-frame` reparte el ciclo en **sextos**: con otro número de
    fotogramas hay que cambiar los porcentajes) y repetición infinita. Un paso del tutorial acepta `demo` (HTML en `.tut-demo-box`);
    el primer paso de `recortar` es «Así funciona» con el ejemplo y el aviso de experimental. Prueba e2e del nº 186 ampliada (6
    fotogramas que cambian solos).

188. **Botón «Tutorial» en la barra del recorte** (captura del usuario marcando el hueco a la derecha de «Dejar solo dentro»).
    `#clip-help` (`.clip-btn`, icono `info`) en `.markup-ctx` de `viewertpl.js`, solo con la herramienta Recortar → `openTutorial('recortar')`
    (el tutorial con el ejemplo animado, aunque ya se haya visto). Prueba e2e del nº 186 ampliada (teléfono y PC).

189. **Doble toque = plano entero** (petición del usuario: con el plano ampliado o muy alejado no podía deslizar a otro plano).
    En `endPointer` (`viewer.js`), en modo `view`, dos toques (o clics) seguidos en una zona libre del plano (sin pin, foto,
    enlace ni adjunto; < 350 ms y < 40 px) → `fitAnimated()` (`fit()` con `.stage.glide`), y ya se puede deslizar (el carrusel
    exige escala ≤ ajuste × 1,08). Prueba e2e en «visor: deslizar…» (teléfono con toques CDP y PC con doble clic; también
    deslizar muy alejado).

190. **Animación suave del doble toque** (vídeo del usuario: con el `.stage.glide` —transición CSS del `transform`— el plano se veía
    recortado, con zonas blancas y un recuadro negro, porque el navegador escalaba la capa enorme y la capa nítida del PDF se
    rehacía al final). `fitAnimated(ms = 320)` en `plans/viewport.js`: animación con `requestAnimationFrame` que recalcula escala
    (interpolada en escala logarítmica) y posición en cada fotograma y llama a `apply()`, como un pellizco; el zoom gira alrededor
    del punto del plano que queda quieto entre el inicio y el final (`t0 + s0·q = t1 + s1·q`); curva de frenada cúbica; un
    `pointerdown` nuevo la detiene; con «reducir movimiento», `fit()` directo. Comprobado con `Page.startScreencast` (22 fotogramas
    continuos, sin cortes). **No usar transiciones CSS del `transform` de `.stage` para zooms grandes.**

191. **Mover los equipos del plano** (captura del usuario con las etiquetas verdes UI-2.04/1 y UI-2.04/2). Pulsación larga (o clic
    derecho en PC, `contextmenu` del lienzo) sobre la etiqueta de un equipo, con permiso de edición → `equipPinMenu` (`views/equipment.js`,
    hoja como la de las fotos; `ICON_EYE/MOVE/TRASH` exportados de `photopins.js`): **Ver ficha**, **Mover** (modo `moveequip` del visor,
    `state.moveEquip = { id, name, from }`, etiqueta con `.pin-moving`, aviso «Toca el nuevo punto de X» con Cancelar → toque →
    `placeEquipPin`, que sustituye el punto de ese plano) y **Quitar de este plano** (`unplaceEquipPin`; el elemento sigue en la lista).
    Mover y quitar avisan con «Deshacer». Prueba e2e «mover o quitar un equipo del plano…» en `equipment.test.mjs` (teléfono con
    pulsación larga por CDP y PC con clic derecho).

192. **Aviso de elementos sin ubicar en Equipos** (petición del usuario: al quitar la etiqueta del plano, que la lista avise y se pueda
    ubicar a mano). `renderEquipment` (`views/equipment.js`): un elemento sin `places` (ningún punto en un plano) lleva en su fila
    `.eq-alert` «⚠ Sin ubicar en el plano» (`.eq-row.eq-unplaced`, borde discontinuo) y, si se puede editar, va dentro de
    `.eq-row-wrap` con el botón `[data-place]` «Ubicar» (`.eq-place-btn`, color `--warn`) → `pickSheetForEquip` (elegir plano de su
    carpeta → tocar el punto en el visor). Filtro `[data-unplaced]` «Sin ubicar N» junto a los estados (solo si hay alguno). En la
    ficha, sin ubicaciones: recuadro `.eq-unplaced-box` y «Ubicar en un plano» como botón principal. Prueba e2e en
    `equipment.test.mjs` (teléfono y PC: quitar del plano → aviso, filtro, ficha, ubicar desde la lista → desaparece).

193. **Deslizar entre las fotos de un equipo** (petición del usuario). `openEquipPhoto(ctx, item, fileId, index, editable)`
    (`views/equipment.js`) es ahora un solo visor con `show()`: título «UMA-03 · foto 2 de 3», ‹ › (`.pv-nav`) y puntitos
    (`.pv-dots`) como el visor de fotos del plano; deslizar sin zoom (`onSwipe` de `mountAnnotatedPhoto`; en vídeos, que no tienen
    gestos, un `pointerdown/up` propio en `.pv-stage`) y ← → en PC (`listenWhile`, no con el editor de anotaciones ni otra ventana
    encima). Descargar/Anotar actúan sobre la foto que se ve. Prueba e2e en `equipment.test.mjs` (teléfono con toques CDP y PC con
    arrastre, botones y teclado).

194. **Etiqueta del plano con el color del estado y estados configurables** (petición del usuario con capturas). `plans/equipment.js`:
    `DEFAULT_STATUS` (los 4 de siempre) y `equipStatuses()/setEquipStatuses(lista)` en `obraplan.equipStatus` (`[{ id, label,
    color }]`, en `SYNCED` de `prefs.js`; sustituye a la constante `EQUIP_STATUS`); `equipStatus(id)` devuelve el primero si ese id
    ya no existe; `inkOn(color)` = texto oscuro o blanco legible; `newStatusId()`. Equipos › **Estados** (`#eq-states`,
    `statusesDialog` en `views/equipment.js`): por estado, color (`input[type=color]` dentro de una baldosa), nombre, vista previa
    de la etiqueta, ▲ subir y ✕ quitar (mín. 1; si lo usan elementos, confirma: se ven como el primero, el dato `status` no se
    toca y «Volver a los de siempre» lo recupera); «Añadir estado». Todo se guarda al momento. `mountEquipLayer` pone
    `--c`/`--ink` en cada `.equip-pin` (CSS nº 194 al final de `styles.css`). Nombres de estado escapados con `esc` (los escribe el
    usuario). Prueba e2e en `equipment.test.mjs` (teléfono y PC).

195. **Porcentaje en los filtros de estado de Equipos** (captura del usuario). Cada botón de estado y «Sin ubicar» lleva
    `<small class="eq-pct">(N %)</small>`(entre paréntesis desde la v201) tras el número (`pct` en `renderEquipment`): % de los elementos a la vista (todo el proyecto o
    la carpeta elegida); «<1 %» si hay alguno pero redondea a 0; «Todos» sin porcentaje. Letra al 74 % del botón. Prueba e2e en la
    del nº 194.

196. **Estados de un equipo marcados por separado** (captura del usuario: «a veces está probado pero no liberado, o comisionado con
    un pendiente de calidad»). `plans/equipment.js`: `marksOf(doc)` = ids marcados en `doc.marks` (sin el primer estado; un
    documento antiguo solo con `status` cuenta como `[status]` si no es el primero), en el orden de la lista y sin los que ya no
    existen; `mainStatusOf(doc)` = el último marcado o el primero. Ficha: botones con `aria-pressed` y ✓ que se marcan y desmarcan
    por separado; el primero («Pendiente») está activo sin marcas y al tocarlo las quita; guarda `{ marks, status: principal }`
    (`status` sigue por compatibilidad). Lista (`views/equipment.js`): `hasStatus(it, id)` para filtros, porcentajes, Excel y
    el recuento de «Estados» (Pendiente = sin marcas; los porcentajes ya no suman 100); la barra apilada y la etiqueta del plano
    usan el principal; la fila muestra una pastilla por estado (`.eq-pills`); el Excel pone en «Estado» los marcados separados
    por comas. Prueba e2e «cada estado se marca por separado» (teléfono y PC).

197. **Excel de Equipos con una columna por estado** (el usuario aceptó la propuesta tras el nº 196): `equipmentWorkbook` añade, tras
    «Estado» (marcados separados por comas), una columna por estado de la lista con «Sí»/«No» (`hasStatus`; Pendiente = sin marcas),
    para filtrar combinaciones. Prueba e2e del Excel ampliada.

198. **Desplegables propios, «Añadir» en el visor de fotos y fotos sin ventana de descripción** (capturas del usuario).
    (a) `js/core/selectmenu.js` → `startSelectMenus()` (desde `boot` de `app.js`): pone `html.sel-menus`, con lo que todo `<select>`
    no múltiple, sin `size` ni `data-native` lleva `pointer-events: none` (el selector del sistema —la ventana gris de Android— no
    se abre); un `click` en captura busca el `<select>` bajo el punto (`selectAt`: en su `<label>` o contenedor) y abre
    `openSelectMenu(sel)`: `.sheet-picker-wrap.sel-wrap` > `.sheet-picker.sel-menu` (z 75, encima de las ventanas) bajo el campo o
    encima si no cabe, opciones `.sel-item` con ✓ en la actual, grupos de `<optgroup>`, buscador si > 12. Elegir pone
    `selectedIndex` y lanza `input` + `change` (la lógica de cada pantalla no cambia; `selectOption` de Playwright sigue valiendo).
    Teclado: Espacio/Intro/F4/Alt+↓ abren; ↑↓ e Intro eligen; Esc (en captura, sin propagar) cierra solo el menú; Atrás también
    (`trackOverlay`). (b) Visor de fotos del plano (`photopins.js`): `.pv-menu-row` con `#pv-add-btn` («Añadir», cámara) a la
    izquierda del ⋮, mismo cristal; abre lo mismo que «Añadir fotos o vídeos» del menú (`addMore`); se oculta con el menú abierto.
    (c) `addPhotoPin` ya no muestra la ventana «Nueva foto» con descripción: guarda el punto al volver de la cámara o la galería
    (también con Atrás en la cámara, que conserva las fotos) y la descripción se escribe luego en el ⋮ del visor. Pruebas e2e:
    «desplegables…» en `equipment.test.mjs`, botón en «fotos del plano… menú desplegable» (`viewer.test.mjs`) y la de vídeo de
    `camera.test.mjs` (sin ventana). Solo abre si el toque **empezó** sobre el `<select>` (`downSel` en `pointerdown`): el clic fantasma de un toque que abrió la
    ventana encima (tocar el plano para agregar un equipo) no lo abre. Ojo: varias `modal()` apiladas se cierran todas con Esc.

199. **«Descargar» y «Anotar» arriba en el visor de fotos del plano** (captura del usuario). `openPhotoViewer` (`photopins.js`):
    `.pv-top` (absoluto arriba a la derecha de `.pv-stage`) con `#pv-download` y `#pv-annotate` (`.pv-top-btn`, cristal como «Añadir»;
    Anotar solo si se puede editar y no es vídeo; sale del menú ⋮). Descargar: sin anotaciones, el original
    (`<plano>_foto_NN.<ext>`, nombre ASCII con `fileSafe`); con anotaciones, hoja «Con anotaciones» (`flattenAnnotatedPhoto`,
    `…_anotada.jpg`) / «Original». Prueba e2e «fotos del plano: … menú desplegable» (`viewer.test.mjs`) ampliada.

200. **Tableros en una sección aparte** (petición del usuario: «los tableros se manejan aparte, no como equipos»). Siguen en el
    almacén `equipment`: un elemento es tablero si su categoría es «Tablero» (`BOARD_CAT`, `isBoardCat`, `isBoard` en
    `plans/equipment.js`; los documentos antiguos sin `cat` con clave TG/TD/TF/TC también). «Tablero» ya no está en las categorías
    de los equipos (`equipCats` la filtra). `renderEquipment(view, ctx, params, kind)` con `KINDS.equip/board` (`views/equipment.js`):
    ruta `#/p/:id/boards` (menú lateral «Tableros», icono `grid`), misma lista, ficha (sin selector de categoría), estados comunes
    (`equipStatuses`), Excel `Tableros-…xlsx` y fotos `Fotos-tableros-…zip`; sin «Categorías». Nombres repetidos y juntar solo
    dentro del mismo tipo. Visor: «+ Agregar» con apartado «Tableros»; etiqueta cuadrada `.equip-pin.is-board`; en 👁 chips
    `#filter-equip` y `#filter-board` (`obraplan.boardLinks`). Prueba e2e en `equipment.test.mjs` (teléfono y PC).

201. **(Quitado en la v209, nº 203.) Metrados de instalaciones según el avance** (petición del usuario: no tiene el metrado; reporta el avance cada semana y cada mes,
    solo metros lineales del recorrido, y prefiere «pintar» lo ejecutado). **Partidas** en el almacén nuevo **`quantities`**
    (IndexedDB **versión 8**, `SYNCED_STORES`, exportar/importar): `{ id, projectId, name, color, unit: 'm' }`; `partidaDialog` (nombre
    sin repetir + 10 colores `RUN_COLORS`), `deleteRunItem` borra también sus recorridos. **Recorridos** = markups `{ type: 'run', itemId,
    points (0-1), done: [{ a, b, at, by }] }`: `done` son fracciones 0-1 de la longitud, sin solaparse (`addDone` añade solo lo que no
    estaba, `removeDone` recorta), con fecha y autor para los informes. Metros = longitud en px × `metersPerPx(sheet)` (calibración del
    plano; se recalculan solos si se corrige la escala). `markup.js`, `exportplan.js` y copiar planos los ignoran (no salen en el PDF ni
    se copian); la importación reasigna `itemId`. **Capa** `svg.runs` (`mountRunLayer`, encima de las anotaciones y debajo de los pines):
    trazo con el color de la partida y lo ejecutado en verde ancho semitransparente; grosores en px de pantalla con `--px` (lo pone
    `viewport.js` = 1/escala). **Visor** (`viewerruns.js`, `bindViewerRuns`): botón de la regla `#run-btn` en `#view-rail` con
    desplegable `#run-menu` (partidas, «Nueva partida…», «Pintar avance», «Quitar avance», «Ver metrados»); modos `run` (cada arrastre
    añade un tramo desde el final del anterior; tramos < 4 px no cuentan), `runpaint` y `rununpaint` (arrastrar sobre el recorrido, a
    ≤ 30 px; un toque marca el tramo entre dos vértices). Barra inferior `#run-bar` (partida, tramos y metros o aviso «Plano sin escala»,
    ↶, Guardar/Listo, ✕); al salir con un recorrido a medias se guarda. En esos modos se oculta `#view-rail`. Un segundo dedo cancela el
    tramo/pintado y pasa a pellizcar. Tocar un recorrido en modo normal → hoja con metros, ejecutado y %, Pintar/Quitar avance, «Marcar
    todo como ejecutado», cambiar partida y eliminar (con «Deshacer»). PC: Intro guarda, Retroceso/Ctrl+Z deshace, Esc sale. 👁 › chip
    «Metrados (N)» (`obraplan.runLinks`). **Pantalla** `#/p/:id/metrados` (menú lateral «Metrados», icono `ruler`): totales, avance por
    partida, avance por **semana** (lunes-domingo) o **mes** con acumulado y % (filtro por partida; `sessionStorage
    obraplan.metradoPeriod`), por plano (enlace) y aviso de recorridos en planos sin escala (no cuentan); «Partidas» (cambiar nombre/color,
    eliminar). **Excel** `Metrados-<código>-fecha.xlsx`: Resumen, Por semana, Por mes, Por plano y Detalle avance (`buildXlsx` admite
    `decimals: true` → formato `#,##0.00`). Prueba `tests/e2e/metrados.test.mjs` (teléfono y PC + plano sin escala). **Pendiente**: la
    longitud vertical (montantes entre plantas) no se mide en el plano; se podría añadir como metros extra por recorrido.

202. **Modelos 3D sin límite de peso** (petición del usuario). Fuera `MAX_SIZE` (400 MB) de `views/models.js`: `freeSpace()`
    (`navigator.storage.estimate`, quota − usage) solo rechaza un archivo que no cabe («No hay espacio»); si el navegador no lo dice,
    se intenta. El servidor (modo equipo) pasa de 500 MB a 8 GB por archivo (`MAX_FILE`, guardado en streaming). Límites que
    quedan: la memoria del teléfono al abrirlo (un modelo enorme puede no abrir o cerrar la pestaña), los zip sin zip64 (4 GB) y el
    espacio del dispositivo. Prueba e2e en `model3d.test.mjs` (teléfono y PC, espacio simulado).

203. **Metrados quitados de la app** (el usuario: «no funciona muy bien, quítalo»; su captura mostraba además el nombre largo del plano
    saliéndose de la tarjeta «Por plano» de la pantalla Metrados). Fuera `js/plans/runs.js`, `js/plans/viewerruns.js`,
    `js/views/metrados.js`, `tests/e2e/metrados.test.mjs`, la entrada «Metrados» del menú y su ruta (`app.js`), la regla `#run-btn`,
    `#run-bar` y el chip `#filter-runs` del visor (`viewertpl.js`, `viewer.js`), `--px` de `viewport.js` y todo el CSS del nº 201
    (también la pastilla de ↶ ↷ en horizontal, que solo hacía falta por el botón de más). **Se conserva** a propósito: el almacén
    `quantities` (IndexedDB v8 no se puede bajar; sigue en `STORES`, `SYNCED_STORES`, exportar/importar) y los markups
    `type: 'run'` ya guardados, que `markup.js`, `exportplan.js` y copiar planos siguen ignorando (no se ven ni se pierden).
    Si se rehace el metrado, partir del commit `0d42808` (v208) para recuperar el código.

204. **Auditoría de código y procesos (v210)** (petición del usuario: «auditoría interna generalizada… buenas prácticas»; sin cambios
    visibles). (a) **Documentación**: `CLAUDE.md` pasó de 2.122 a ~315 líneas: queda la guía vigente (arquitectura, proceso,
    módulos, reglas, estado, pendientes, preferencias, trampas) y el registro numerado nº 1-203 se movió a `docs/historial.md`
    (los «nº N» del código remiten aquí). Nueva sección «Reglas del código» que junta las convenciones dispersas (listenWhile,
    trackOverlay, avisos importantes, colores, zoom animado, `esc`, nombres ASCII, claves `obraplan*`). Estado actual sin
    entradas obsoletas (prefijos de equipos, puntitos) y trampas de CDN que ya no aplican. README con Equipos y tableros,
    búsqueda/OCR, Modelos 3D, Papelera y los temas actuales. (b) **Código sin uso**: 25 reglas CSS de funciones quitadas
    (lecturas descartadas, prefijos, «Limpiar todo», avance de lectura, recuadros verdes de códigos leídos, vista previa de fotos
    antigua, `flash-focus`, `btn-link`); exportaciones muertas (`isBoard`, `equipId`, `splitEquipId`) y 18 exportaciones que solo
    se usaban dentro de su archivo pasan a internas; `fileSafe` duplicado (`photopins.js`, `views/equipment.js`) pasa a `ui.js`.
    (c) **Proceso**: `npm run check` falla ahora también con **exportaciones que ningún otro archivo usa** (app, pruebas y
    scripts), para que no se acumulen restos al quitar funciones. **Pendiente de esta línea** (no se hizo por riesgo): reordenar
    `styles.css` (bloques añadidos al final que pisan reglas anteriores; hacerlo con comparación de capturas como en el nº 147) y
    partir `views/equipment.js` (1.200 líneas) y `views/viewer.js`.

205. **Equipos y Tableros repartidos en módulos (v211)** (propuesta tras la auditoría del nº 204, aceptada por el usuario; sin cambios
    visibles). `views/equipment.js` (1.213 líneas) queda solo con la pantalla (`renderEquipment`, ~300) y el resto pasa a:
    `plans/equipitems.js` (carpetas `ROOT/inside/folderName`, `KINDS`, `itemOf/loadItems`, separar por carpeta del nº 182, estados
    de un elemento, `folderTree`, `catOrder`), `views/equipdialogs.js` (nueva categoría, Categorías, Estados, «Agregar» con
    `catOptions`/`noSpaceAfterDot`), `views/equipcard.js` (ficha, visor de fotos del equipo, abrir por id, elegir plano, ubicar y
    quitar del plano), `views/equipexport.js` (Excel y fotos .zip; `pathSafe`, `MEDIA_EXT`) y `plans/equiplayer.js` (etiquetas
    del visor y su menú). Sin dependencias circulares: items ← diálogos, exportar ← ficha ← pantalla; la capa del visor solo usa
    items, así el visor ya no carga la pantalla de Equipos. Partición hecha con un script (bloques por declaración de primer nivel
    e importaciones recalculadas); `viewer.js` importa de los módulos nuevos. `views/viewer.js` no se partió más: lo que queda
    comparte el estado del visor (zoom, modo, selección) y el riesgo no compensa.
    **Fallo encontrado por las pruebas** durante la partición: «Exportar a Excel» no descargaba porque `equipexport.js` no
    importaba `equipStatuses` (solo se usaba tras `...` y el script, como `npm run check`, no reconocía ese uso). Arreglado, y
    `check.mjs` ya cuenta `...nombre` como uso de una importación.

206. **El PDF a la vista ya no se cierra mientras se amplía** (informe de ⚙ › Diagnóstico del usuario, v211, PC con Edge, 1 proyecto con
    47 planos: «Promesa sin controlar (×2) · Cannot read properties of null (reading 'sendWithPromise')» en `hires.js` al redibujar
    nítido). Causa: `hires.js` guardaba como mucho 3 PDF abiertos y cerraba el más antiguo al abrir otro; con muchos planos, la lectura
    del texto en segundo plano (`warmTextIndex`, citas, `needsOcr`, OCR) abría otros PDF y cerraba el del plano a la vista, cuya capa
    nítida seguía usando su página. Ahora la caché lleva la cuenta de quién usa cada documento: `withDoc(fileId, fn)` lo reserva mientras
    dura un trabajo (texto, OCR, comparar, exportar, ancho del papel) y la capa nítida lo retiene mientras su plano sigue en la página
    (`holdDoc` con `alive()`); solo se cierran los que nadie usa (puede haber más de 3 abiertos un momento). Por seguridad, si el
    documento se cerrara igualmente, la capa lo vuelve a abrir una vez y no deja una promesa sin controlar. `openDoc` desaparece (la
    comprobación de exportaciones sin uso del nº 204 lo detectó). Prueba e2e en `viewer.test.mjs` (PC: 5 PDF, ampliar, leer el texto de
    los otros 4 y volver a ampliar; falla sin el arreglo: la capa nítida no se vuelve a dibujar).

207. **Botones ‹ › para cambiar de plano en PC (v213)** (petición del usuario con captura del visor en Windows: «botones en la parte
    inferior al lado del nombre para cambiar de plano»). En el chip del nombre del plano (abajo, `#sheet-title-chip` de `viewertpl.js`)
    hay ahora `#stc-prev` y `#stc-next` a cada lado; usan el mismo carrusel que deslizar y las flechas (`swipeSheet(dir)`, nº 160/165)
    y siguen el orden de todo el proyecto (`projectSequence`). `createSheetSwipe` expone `neighbor(dir)` para desactivarlos en el
    primer/último plano y poner en el `title` el nombre del plano al que se va. Solo se muestran con ratón
    (`@media (hover: hover) and (pointer: fine)`); en el móvil el chip queda como estaba (se desliza con el dedo). Prueba ampliada en
    «visor: deslizar…» de `viewer.test.mjs` (PC: visibles, título y navegar adelante y atrás; teléfono: ocultos).

208. **Texto de la etiqueta de versión del plano (v214)** (petición del usuario con captura: «V1 - Subido: 01 dic 2026, así es como quiero
    que diga esa parte»). `#version-chip` (`viewertpl.js`) pasa de «v1 · 01 dic 2026» a «V1 - Subido: 01 dic 2026» (fecha de subida
    del plano, o de creación si no la tiene). Comprobado en la prueba «visor: deslizar…» (PC).

209. **Auditoría para uso masivo y copia de seguridad en la nube (v215)** (petición del usuario: «auditoría interna de la arquitectura,
    el código y los procesos, sin errores cuando se use masivamente, y deja implementada la copia de seguridad en la base de datos en
    la nube»). Medido con una prueba de carga nueva (`scripts/carga.mjs`, `npm run carga`): 200 usuarios a la vez registrándose,
    iniciando sesión, subiendo 100 tareas, bajando todo en un dispositivo nuevo y sincronizando.
    **Fallos encontrados y arreglados en el servidor** (cada uno con prueba en `server/test/robust.test.js`, que falla con el código anterior):
    (1) las contraseñas usaban `scryptSync`: cada inicio de sesión bloqueaba el servidor; con 200 a la vez nadie recibía respuesta durante
    **2,9 s** (ahora `scrypt` asíncrono: bloqueo máximo 0,25 s, total de la prueba 13,1 s → 3,8 s; además, un email que no existe tarda
    lo mismo, para no revelar qué cuentas hay). (2) Tras un proxy (Render, Fly.io…) todos los usuarios tenían la IP del proxy y el
    límite de 30 intentos de acceso cada 10 min bloqueaba a **todos** a la vez: `TRUST_PROXY=1` usa X-Forwarded-For. (3) Los contadores
    de intentos por IP y por email crecían sin límite en memoria: se limpian cada 10 min. (4) Una subida cortada (teléfono sin señal)
    dejaba la petición esperando para siempre con el archivo abierto y el «.part» en disco: ahora `pipeline` la cancela y lo borra, y al
    arrancar se borran los restos. (5) Un error al leer un archivo al enviarlo (`createReadStream().pipe` sin control) **tumbaba el
    servidor**: ahora se cierra esa respuesta y nada más. (6) Node corta toda petición de más de 5 min: partía la subida de planos grandes
    con mala cobertura (ahora sin límite total, pero se corta una conexión 2 min inactiva y unas cabeceras de más de 1 min).
    (7) `/sync` enviaba de golpe todo lo pendiente a un dispositivo nuevo (cientos de MB con proyectos grandes): ahora por páginas de 2000
    documentos con `more: true` (la app pide el resto enseguida; las versiones viejas de la app lo bajan en varias rondas sin perder nada).
    (8) Consultas sin índice que recorrían tablas enteras en cada petición: proyectos de un usuario, sesiones, invitaciones por email y,
    sobre todo, el número de tarea/parte (`json_extract` sobre todas las tareas de todos los proyectos en cada tarea nueva): índices nuevos,
    subir 100 tareas pasa de 0,78 s a 0,33 s con 200 usuarios. (9) Límite general de 1200 peticiones/min por IP (429). (10) El tipo de un
    archivo subido (dato del usuario) iba tal cual en la cabecera; ahora se valida, y los archivos se sirven con `CSP sandbox` (un .html
    adjunto no puede ejecutar nada en la web de la app). (11) `/api/health` comprueba la base de datos; `index.js` registra errores sin
    controlar y apaga de forma ordenada; `PRAGMA synchronous = NORMAL` (WAL). **En la app**: la sincronización periódica espera cada vez
    más si el servidor falla (15 s → 5 min con azar, para que miles de teléfonos no lo saturen al volver) y sigue pidiendo páginas con `more`.
    **Copia en la nube**: `js/backup/cloudbackup.js` + API `/api/backups` (tablas `backups`, `backup_blobs`, `backup_refs`): incremental (el
    servidor dice qué archivos le faltan; cada archivo se guarda una vez aunque esté en varias copias), datos.json comprimido en la base de
    datos, últimas 10 copias por usuario, límite de espacio (`BACKUP_QUOTA_GB`, 20), los archivos sin copia se borran (tras 1 h de margen),
    al borrar la cuenta se borran sus copias, hasta 4 copias guardándose a la vez (si no, 503 y la app reintenta). En modo local (GitHub
    Pages) se conecta a la dirección del servidor con email y contraseña (o crea la cuenta): la API admite CORS (`CORS_ORIGINS`) con
    token, sin cookies; exige https salvo localhost. Tarjeta «En la nube (servidor PlanMark)» en ⚙ › Copia de seguridad (incluir en la
    copia diaria, subir ahora, ver copias y restaurar, borrar, desconectar); entra en el aviso diario junto al dispositivo y Drive (con
    «Esperar a tener WiFi»); en un teléfono sin proyectos no propone subir una copia vacía sino restaurar. Diagnóstico muestra su estado.
    Pruebas: `server/test/backup.test.js` (incremental, aislamiento entre usuarios, 10 copias, limpieza, espacio, datos no válidos,
    borrar cuenta) y `tests/e2e/cloudbackup.test.mjs` (teléfono y PC: app en modo local + servidor en otra dirección, copia, segunda
    copia sin archivos nuevos y restaurar en otro dispositivo vacío). **Procesos**: la CI ejecuta la prueba de carga (100 usuarios);
    README con las variables nuevas; Dockerfile con HEALTHCHECK. **Pendiente** (bajo riesgo): tokens de sesión con hash en la base de datos
    y copia automática de `DATA_DIR` en el alojamiento.

210. **Copias de seguridad automáticas y acumulativas (v216)** (petición del usuario: «las copias deben ser automáticas tanto en
    el servidor como en el dispositivo, acumulativas: la primera vez todo y después solo los cambios»). **Antes**: cada día a las 21:00
    salía una ventana preguntando; la copia del dispositivo era siempre un .zip con todo (cientos de MB cada día) y la de la nube subía
    datos.json completo en cada copia. **Ahora**: `js/backup/delta.js` guarda por destino una huella (hash cyrb53) de cada fila de la
    última copia (en IndexedDB `meta`, `backupTarget:<destino>`) y calcula qué filas se crearon, cambiaron o borraron (+ preferencias);
    una copia de cambios es `{ format: 'obraplan-delta', put, del, prefs? }`. **Nube**: sube solo los archivos que faltan y la copia de
    cambios con `base` = id de la copia anterior; el servidor (`applyDelta` en `server/app.js`) la aplica sobre esa copia y guarda la
    versión completa (cada una se restaura sola; columna nueva `backups.changes`); si la base ya no existe responde 409 `needFull` y la
    app manda todo. Conservación: las 10 últimas **y** la última de cada día de los últimos 30 días (con copias cada 2 h, solo 10 serían
    menos de un día de historial). **Dispositivo**: con carpeta elegida (PC), espejo `PlanMark-copia/` (datos.json + archivos/<id>) que
    solo escribe los archivos nuevos y quita los borrados (lo que hay en disco manda: si falta algo se vuelve a escribir); sin carpeta
    (Chrome de Android no deja elegirla), una serie en Descargas: `PlanMark-copia-completa-AAAA-MM-DD.zip` (con `chain`) y luego
    `PlanMark-cambios-AAAA-MM-DD-NN.zip` (cambios.json + solo los archivos nuevos); cada 30 o si ya pesan más que la completa, otra
    completa. «Restaurar desde archivos» admite varios .zip: toma la completa más reciente y aplica sus cambios en orden (si falta uno
    intermedio, restaura hasta ahí y avisa); sin la completa, error claro (no va al registro de errores). «Restaurar desde carpeta» en
    PC. **Automática**: ya no hay ventana; `backupui.js` hace la del dispositivo y Drive una vez al día pasada la hora (o al abrir la app)
    y la de la nube cada 2 h si hay cambios; con datos móviles y más de 20 MB de archivos nuevos espera al WiFi; el progreso solo se ve
    si tarda más de 1,5 s; los fallos automáticos se avisan como mucho una vez al día por destino; si la carpeta perdió el permiso, aviso
    con botón «Permitir». `exportPrefs` usa los valores por defecto de la copia diaria (si no, la primera copia contaba un cambio falso).
    Se quitaron el aviso diario (`promptBackup`), `estimateBackup`/`estimateDeviceBackup`, `backupDue` y sus estilos. Pruebas: servidor
    (copia de cambios aplicada, base ajena o inexistente → `needFull`, archivo sin subir, almacenes con nombres raros; conservación por
    días) y e2e nuevo `devicebackup.test.mjs` (Descargas en teléfono y PC: completa → «sin cambios» sin descarga → cambios de < 5 KB →
    cambios con una foto → restaurar en otro teléfono eligiendo todas, y error con solo las de cambios; automática al abrir la app sin
    ventana; carpeta en PC con el almacenamiento privado del navegador: no reescribe lo que no cambió, quita lo borrado, restaura);
    `cloudbackup.test.mjs` comprueba que la primera copia empieza sola, «Subir ahora» sin cambios no sube nada y la de un cambio pesa
    < 5 KB y llega a otro dispositivo.

211. **Arquitectura explicada en PDF y dos mejoras del servidor (v217)** (petición del usuario: «dame la arquitectura del sistema en un
    PDF explicado, no soy ingeniero; si ves que algo se puede mejorar, hazlo y vuelve a replantear la arquitectura»). Se escribió
    `docs/arquitectura.html` → `docs/PlanMark-arquitectura.pdf` (lenguaje sencillo, diagramas, glosario; generado con Chromium de
    Playwright: `node scripts/arquitectura-pdf.mjs`). Mejoras hechas en la revisión (los dos pendientes del nº 209): (1) **sesiones con
    hash**: la tabla `sessions` guarda el SHA-256 del token, no el token (quien obtuviera una copia de la base de datos no podría entrar
    con ella); las bases de datos anteriores se convierten al abrir (`PRAGMA user_version` 0 → 1) **sin cerrar ninguna sesión**; los ids
    públicos de sesión siguen siendo los mismos (16 primeros caracteres del hash). (2) **Copia diaria de la base de datos**
    (`server/snapshot.js`): `VACUUM INTO` en un hilo aparte (`worker_threads`, para no bloquear el servidor con bases grandes) a
    `DATA_DIR/snapshots/obraplan-AAAA-MM-DD.db`, se guardan `SNAPSHOT_DAYS` (7); al arrancar y cada hora comprueba si falta la de hoy.
    No incluye los archivos (planos, fotos): eso sigue siendo la copia del disco del alojamiento. Documentación interna al día (módulo
    `backupui.js` y la trampa de las pruebas a las 21:00 ya no hablaban de la ventana diaria). Pruebas: 3 nuevas en
    `server/test/robust.test.js` (el token no está en la base de datos y el valor guardado no sirve para entrar; una base de datos con
    tokens sin hash se convierte sin cerrar la sesión; la copia diaria tiene los datos, una por día, se guardan solo las últimas).

212. **Informe fotográfico en PDF o Word y notas de voz (v218)** (petición del usuario, tras la lista de ideas: «empieza por las
    fotografías y su informe en Word o PDF (elección del usuario) y también lo de las notas de voz»). **Informe**
    (`js/project/photoreport.js`, `reportpdf.js`, `reportdocx.js`): sustituye al «Informe» imprimible de Tareas (abría una ventana
    emergente e imprimía: en Android no servía y la vista previa lo bloquea). Ventana: formato PDF / Word (se recuerda en
    `obraplan.photoReport`), fotos de las tareas de la lista actual (con sus filtros), fotos de los puntos de fotos de los planos (si la
    lista filtra por plano, solo de ese plano), también tareas sin fotos, y periodo (todas, hoy, 7 días, 30 días o fechas elegidas; por la
    fecha de guardado del archivo de cada foto). Cada foto lleva sus anotaciones (se monta fuera de la pantalla con
    `mountAnnotatedPhoto` y se aplana con `flattenAnnotatedPhoto`), se reduce a 1600 px en JPEG (el informe se puede mandar por correo)
    y lleva «Foto N · fecha hora»; cada tarea o punto lleva un recorte 3:2 del plano base con una marca (número de la tarea en el color
    de su estado, o punto azul) y los datos, descripción, lista de verificación y comentarios (las notas de voz como «Nota de voz (0:12)»).
    Los vídeos no caben en un documento: se cuentan. PDF con pdf-lib (`loadPdfLib` ahora exportado de `exportplan.js`), A4, Helvetica
    (caracteres fuera de WinAnsi sustituidos), fotos de dos en dos, pie «Página N de M». Word sin librerías: zip (`blobZip`) con
    document.xml, estilos, pie con número de página y las fotos en `word/media`, en tablas sin bordes de dos columnas (se puede editar
    antes de enviar; probado abriéndolo con LibreOffice). **Notas de voz** (`js/media/voicenote.js`): micrófono junto a «Enviar» en los
    comentarios (ficha informativa y edición): barra roja con tiempo, papelera (descarta) y «Enviar»; Opus a 32 kbit/s, máximo 5 min; si
    se apaga la pantalla o se cierra la ficha a mitad, se guarda lo grabado. Se guarda como archivo del proyecto (`saveFile`) y el
    comentario lleva `audioId` y `dur` (el servidor ya fusiona los comentarios por id; sin cambios en el servidor). Reproductor propio
    (▶/❚❚, barra, tiempo; una nota a la vez). Borrar la tarea definitivamente borra sus audios; `importProject` reasigna `audioId`.
    Iconos nuevos `mic`, `play`, `pause`, `stop`. Pruebas: `tests/e2e/photoreport.test.mjs` (4, teléfono y PC): informe PDF (6
    imágenes: 4 fotos + 2 recortes; páginas con pdf-lib) y Word (contenido, «Fotos en los planos», 6 fotos), formato recordado; nota de
    voz con el micrófono simulado de Chromium: grabar ≥ 2 s, se guarda como audio, se reproduce y pausa, descartar no guarda nada.
    **Protocolos desde Excel** (pedido a la vez): solo se explicó la propuesta al usuario; no se ha hecho.

213. **Protocolos desde Excel (v219)** (propuesta explicada en el nº 212; el usuario dio el visto bueno enviando su formato real
    `PTC-CA-0224_Rev.01.xlsx`, protocolo SAT de presurización de escaleras con dos hojas; **no está en el repo**: el repo es público y es
    un formato de su empresa). Partes › Plantillas › **«Importar formato Excel»**: el archivo se guarda tal cual en el proyecto
    (`saveFile`) y se crea una plantilla `kind: 'excel'` con `source: { fileId, name, sheets }` y campos con `x` (dónde se escriben:
    `{ sheet, mode, ref | refs | rows | cols, prefix, mark, chars }`). **Lectura** (`js/project/excelform.js`, sin librerías): `unzipAll`
    nuevo en `core/zip.js` (store y deflate con `DecompressionStream('deflate-raw')`), DOMParser de sharedStrings, workbook (+ rels,
    área de impresión), estilos (bordes, rellenos, fuente, alineación y sangría), celdas combinadas y anchos. **Detección**: cada fila se
    parte en tramos por bordes verticales y combinaciones; casilla = tramo vacío con borde a ambos lados (sin color, salvo tras «Etiqueta:»);
    el texto que no cabe y se sale a la celda vacía de al lado (si no está alineado a la derecha) es parte de la etiqueta; «Etiqueta:» o
    Nombre/Firma/Fecha sin casilla = se escribe a continuación (`append`, conserva lo que ya traía, p. ej. el nombre del proyecto, como valor
    por defecto); fila con SI/NO/N/A = puntos de inspección (`check`, X centrada); casillas Wingdings (£) con su texto delante = opciones
    (`mark`: Wingdings 2 → «R», Wingdings → «þ»); títulos de columna apilados (P. Cerrada → Proyecto/Real) se añaden al nombre; filas solo de
    casillas bajo títulos = tabla (`grid`); título + ≥ 3 filas vacías a todo lo ancho = texto largo (`lines`, repartido por filas, con las
    observaciones de los no conformes al final); mayúsculas sin casilla = sección; etiquetas repetidas = bloques numerados («Equipos para
    pruebas 1…4»); el encabezado (combinaciones de la primera fila) no se pide; unidades entre paréntesis → número. Con su formato salen
    106 datos en 14 secciones, todos en su celda (comprobado contra la hoja dibujada con LibreOffice). **Revisión**: el editor de plantillas
    muestra dónde va cada dato (hoja · celda), deja cambiar nombre y tipo (texto/número/fecha donde tiene sentido), quitar y mover;
    «Ver en la hoja» (`js/views/excelsheet.js`) dibuja la hoja como tabla con las celdas de cada dato resaltadas y numeradas (tocar una dice
    cuál es); «Añadir dato de la hoja» = tocar una celda vacía (propone como nombre el texto de su izquierda y lo coloca en su orden).
    **Llenado**: la pantalla de partes de siempre con dos tipos nuevos: `grid` (tabla con desplazamiento lateral) y `sign` (firma con el
    dedo dentro del formato; al firmar se llenan solos el nombre y la fecha de esa persona si están vacíos); con firmas en el formato no se
    muestra la firma general del parte. **«Descargar Excel»** (`js/project/excelfill.js`): edita solo las celdas de los campos (texto en
    línea o número, mismo estilo; las X de SI/NO/N/A con un estilo centrado añadido a styles.xml), firmas como imágenes PNG en el dibujo de la
    hoja (el existente, con el logo, o uno nuevo; `oneCellAnchor` dentro de su celda), `fullCalcOnLoad` y sin calcChain; el resto del libro se
    copia tal cual (`storeZip`). `createForm` copia `source`; `importProject` reasigna `source.fileId` y los `fileId` de las firmas; borrar el
    parte borra sus firmas; la impresión muestra tablas y firmas. Prueba: `tests/e2e/excelprotocol.test.mjs` (2, teléfono y PC) con un formato
    propio generado con openpyxl (`fixtures/protocolo-prueba.xlsx`): detección (15 datos, celdas exactas, tipos), revisión en la hoja, añadir un
    dato tocando su celda, llenar (SI/NO con observación, opción con casilla, firma dibujada, número, tabla, comentarios) y comprobar el .xlsx
    descargado celda por celda (firma en `xl/media`, dibujo en la fila de «Firma:», combinaciones intactas). Trampa vista en la prueba del
    teléfono: abrir otra ventana mientras la anterior aún se cierra (0,19 s) la cerraba (el `history.back()` llega después); la prueba espera.

214. **Se quitan los protocolos desde Excel (v220)** (el usuario, tras verlos: «no es muy práctico eso que acabamos de implementar,
    mejor quítalo»). Se restauró el código de la v218 en los archivos que tocó el nº 213 (`styles.css`, `db.js`, `icons.js`, `zip.js`,
    `project/forms.js`, `views/forms.js`, `formDetail.js`, `templateEditor.js`, README y prompt) y se borraron `excelform.js`,
    `excelfill.js`, `views/excelsheet.js`, su prueba e2e y el formato de prueba. Datos: las plantillas `kind: 'excel'` y sus partes que se
    hubieran creado en la v219 se conservan y se ven como plantillas normales (los campos de tabla y firma se muestran como texto). No
    volver a proponer esta función.

215. **Puntitos del visor de fotos encima de los botones y pruebas de la CI (v221)** (el usuario creyó que se había borrado el informe
    fotográfico: sigue en Tareas › «Informe»; al revisarlo se vio que la CI de GitHub fallaba desde la v216 y pidió investigarlo).
    Dos pruebas fallaban siempre en GitHub y pasaban en el contenedor: (1) «fotos del plano… (teléfono)»: los puntitos (centrados en la fila
    de abajo) quedaban bajo «Añadir» por 0,4 px con la fuente del runner; en la pantalla del usuario (384 px) choca con solo 2 fotos y con 8
    también tapa el zoom. Arreglo: `.pv .pv-dots` encima de la fila de botones (76 px; 68 px en horizontal bajo), con ajuste de línea. La
    prueba del teléfono usa ahora 384×832 (falla sin el arreglo) y comprueba también el zoom; la de «Descargar/Anotar a la derecha» mide
    respecto a la foto y no a un tercio exacto de la pantalla. (2) «copia en una carpeta (PC)»: en la CI la página se cierra justo tras
    restaurar y recargar («Target page, context or browser has been closed»); no se reproduce aquí (mismo Chromium 1243). Se añadió a la
    prueba un rastro (navegaciones, consola, cierre/caída de la página y del navegador) que sale en el error, para ver la causa en la CI.
    Resultado en la CI: la prueba de las fotos ya pasa; el rastro de la de la carpeta mostró `page close` + `browser disconnected` justo
    después de la recarga que hace la app tras restaurar (sin errores de la app antes). Es el navegador de la CI el que cae al recargar tras
    leer del almacenamiento privado que la prueba usa como carpeta (las restauraciones desde .zip, que también recargan, pasan). La prueba
    comprueba ahora los datos restaurados al salir «Copia restaurada», antes de esa recarga. En un PC real la carpeta es una carpeta del
    disco, no ese almacenamiento; en el Android del usuario no se usa (copia en Descargas).
    En la siguiente pasada de la CI falló una vez «planos: mover y copiar a otra carpeta (PC)» (pasaba en todas las anteriores): `modal()`
    enfoca su primer campo a los 30 ms y en la CI lenta eso llegaba después del `fill`, así que Enter caía en el desplegable. La prueba
    pulsa ahora Enter en el propio campo (`page.press`). Para una persona no pasa (nadie escribe en 30 ms).

216. **Prueba de 1000 usuarios a la vez e informe en PDF** (petición del usuario: «realiza una prueba con 1000 usuarios a la vez usando la
    app y muéstrame las gráficas en un informe breve en PDF con los parámetros necesarios para que un ingeniero senior pueda validarla»).
    `scripts/carga1000.mjs`: servidor en su propio proceso (`carga1000/servidor.mjs`, envía cada segundo CPU, RSS, retardo del bucle de
    eventos y conexiones), 1000 usuarios en 3 procesos (`carga1000/usuarios.mjs`, las mismas peticiones que `js/core/sync.js`), 50 proyectos
    de 20 personas con 100 tareas y 5 fotos; entrada en 60 s, 5 min de trabajo (sync cada 15 s, cambio en el 25 % de las vueltas: comentario
    en tarea ajena, tarea nueva o estado propio; foto de 250 KB cada ~4 min; abre el 20 % de las fotos nuevas), 2 ráfagas de los 1000 a la vez
    y sincronización final; 3 teléfonos Chromium con la app real en modo equipo (sesión en `obraplan.session`). Comprueba al final que cada
    copia local coincide con el servidor (huella SHA-1) y que no se pierde ningún comentario concurrente. `scripts/carga1000-informe.mjs`
    genera el PDF (gráficas SVG propias, Chromium) a partir de `docs/carga1000-resultados.json`. Resultado (contenedor de 4 núcleos):
    33 654 peticiones, 0 errores; sync p50/p95/p99 1/2/4 ms en trabajo normal; ráfaga de 1000 a la vez resuelta en ~0,27 s (p99 250 ms);
    CPU del servidor ~7 % de un núcleo (55-75 % durante la entrada, por scrypt), 209 MB de RAM, bloqueo p99 ~11 ms (104 ms en la ráfaga);
    1000/1000 copias idénticas, 0 de 2668 comentarios perdidos, 1652/1652 fotos en disco; los teléfonos arrancan en 0,6 s y tienen el
    proyecto en 0,9 s, y ven las tareas de los demás en p50 8 s (lo marca el intervalo de 15 s de la app). Límites por IP desactivados en la
    prueba (todos salen de 127.0.0.1); no incluye latencia de internet ni TLS.

217. **Preparación para 10 000 usuarios: límites por persona, cola de contraseñas, prueba escalonada hasta 15 000 y pruebas k6 (v222)**
    (pregunta del usuario: «¿cuál sería la mejor manera de simular 10 000 personas a la vez?»; se le explicó el plan —modelo de uso con
    números, servidor de pruebas igual al real, generadores de carga en otras máquinas, k6, prueba híbrida con teléfonos reales,
    escalones/pico/resistencia— y respondió «hazlo como creas conveniente, siempre que no dejes nada expuesto de mi PC o mis datos»).
    **Servidor** (`server/app.js`, `index.js`): (1) el límite general de peticiones ahora es por sesión (`userLimit`, 600/min) cuando la
    petición lleva token; sin sesión sigue por IP (`apiLimit`, 1200/min) y cada IP tiene un techo de 20 × `apiLimit` para que inventar
    tokens no salte el límite. Antes, 300 teléfonos tras la misma IP (operador móvil con CGNAT, wifi de obra) bastaban para que los
    siguientes recibieran 429. (2) Un inicio de sesión correcto devuelve su intento a la IP (`attempts…pop()`): 40 personas de una obra que
    entran por la mañana ya no bloquean a la 31.ª; los fallidos siguen contando. (3) Cola de contraseñas por servidor (`gate`: 2 scrypt a la
    vez, cola de 2000; más → 503 «El servidor está muy ocupado…»): con miles de accesos a la vez, los hilos de Node (que también leen y
    escriben las fotos) ya no se llenan de contraseñas. `npm start` sube `UV_THREADPOOL_SIZE` a 8. Variables nuevas: `IP_LIMIT`,
    `API_LIMIT`, `USER_LIMIT`. 4 pruebas nuevas en `robust.test.js` (misma IP con varias sesiones, tokens inventados, inicios correctos que
    no gastan intentos, cola llena → 503 y vuelta a la normalidad, datos de prueba de carga).
    **Prueba escalonada** (`node scripts/carga1000.mjs 1000,2500,5000,10000,15000 3` + `node scripts/carga1000-informe.mjs
    resultados/carga-escalonada.json`): mismos usuarios simulados que el nº 216, que se suman por escalones de 3 min (cada grupo entra en
    30 s); el 90 % ya tiene la sesión guardada (como en la app, duran 30 días) y el 10 % escribe la contraseña; quien recibe 503/429 al
    entrar reintenta a los pocos segundos. El informe añade la tabla y las gráficas por escalón y marca el primero que pasa un umbral
    (p95 > 300 ms, errores > 0,1 %, CPU > 80 %, bloqueo > 200 ms) o los primeros síntomas. Resultado (contenedor de 4 núcleos, servidor
    y clientes juntos): 565 037 peticiones, 0 errores; sync p95 2-4 ms y CPU media 7 %→50 % de un núcleo de 1000 a 10 000 usuarios;
    con 15 000, p95 151 ms, p99 386 ms, CPU media 66 % (picos 88 %), bloqueo p99 162 ms: primeros síntomas de saturación de un solo
    proceso. Ráfaga de los 15 000 a la vez: la última respuesta a los 9,8 s (~1500 sync/s). 15 000/15 000 copias idénticas, 0 de 47 811
    comentarios perdidos, 28 096 fotos en disco (6,9 GB), base de datos 86 MB, RAM máx. 481 MB. PDF en
    `docs/PlanMark-prueba-15000-usuarios.pdf`; los datos brutos (32 MB) quedan en `resultados/`, que no se sube.
    **k6** (`pruebas/k6/`, instrucciones en `LEEME.md`): `planmark.js` reproduce la app (entrar con reintentos, descarga inicial,
    sync cada 15 s con comentarios/tareas/estados/fotos, abrir fotos, llegada a compañeros), escenarios `trabajo`, `escalones` y `pico`,
    umbrales p95 < 300 ms y errores < 0,1 %, reparto entre máquinas con `TRAMO=n/N` y submedidas por minuto y por escalón (pedidas como
    umbrales que siempre se cumplen, para que salgan en el resumen); el resumen no incluye la dirección del servidor ni contraseñas.
    `local.mjs` (`npm run pruebas:k6 -- 500 trabajo 5`): servidor temporal en 127.0.0.1 + datos de prueba + k6 + CPU/memoria del
    servidor + PDF (`informe.mjs`). `npm run admin -- prueba-carga crear <N>` / `borrar`: cuentas `carga<N>@prueba.invalid` y obras de 20
    con 100 tareas, contraseña aleatoria nueva; se niega si el servidor tiene cuentas reales. `.github/workflows/carga-k6.yml`
    (Actions › «Prueba de carga (k6)»): servidor temporal dentro de GitHub, o un servidor de pruebas publicado (secretos `PRUEBA_URL` y
    `PRUEBA_PASSWORD`) desde 1-4 máquinas; k6 v1.4.0 descargado con su sha256 comprobado; informe como artefacto «informe-pdf».
    k6 envía por defecto estadísticas de uso a Grafana: se desactiva (`--no-usage-report`, `K6_NO_USAGE_REPORT`). Probado aquí con
    k6 v1.4.0 (escalones de 100 y 300 usuarios); el flujo de GitHub con servidor publicado no se ha podido probar (no hay servidor).
    **Siguiente paso** (cuando se publique el servidor): servidor de pruebas igual al real, escalones hasta 15 000, pico de 10 000 y
    resistencia de 60 min con 4 máquinas de GitHub. Si el objetivo pasa de ~10 000 a la vez, el cambio de arquitectura siguiente sería
    repartir el servidor en varios procesos (o PostgreSQL) y que la sincronización «sin cambios» sea aún más barata.

218. **Prueba de paletas en vivo, temporal y reversible (v223)** (petición del usuario: probar 3 paletas —Obsidian Studio, Nordic Paper y
    Slate & Emerald— frente al diseño actual, en modo prueba aislado, con selector flotante y guardado en `localStorage`
    «preview_theme»). Archivos propios: `css/theme-preview.css` (fichas de cada paleta conectadas a las variables de la app —`--bg`,
    `--surface`, `--surface-2`, `--border`, `--text`, `--muted`, `--accent`, `--bar`, `--glass*`, `--pane-*`, `--grad*`, sombras— y
    arreglos de las reglas que dependen de `data-theme="light|dark"`: inicio con fondo blanco y degradados del nº 105, manchas de color
    del fondo en PC, fondo del visor, gráfico del Panel, resplandores del acento; `tabular-nums` en contadores), `js/core/theme-preview.js`
    (script clásico en `<head>`, sin parpadeo; barra plegable abajo a la derecha que no toca el «+» de la app) y
    `tests/e2e/themepreview.test.mjs` (teléfono y PC). En `index.html`, dos líneas marcadas «MODO PRUEBA DE PALETAS».
    La app ya usaba `data-theme` (light/dark): el script guarda ese valor y lo devuelve al volver a «Original»; si la app lo cambia con
    una paleta puesta, lo apunta como el nuevo original y mantiene la paleta (MutationObserver; igual con `meta[name=theme-color]`).
    Especificidad `html:root:root[...]` (0,3,1) para ganar a `<style id="theme-vars">` sin `!important`. Contraste: en Emerald el texto
    blanco sobre `#10B981` (2,5:1) y sobre `#F87171` (2,8:1) no llega, así que lleva verde y rojo muy oscuros; en Obsidian, los enlaces de
    texto en `#6366F1` sobre `#161B22` quedan en ~3,8:1 (por debajo de 4,5:1 para texto pequeño: dato a tener en cuenta al elegir).
    No se tocan los planos, anotaciones, el 3D, la cámara ni los colores de estado de las tareas. `scripts/project.mjs` recoge ahora
    todos los `css/*.css` para el service worker (antes, lista fija), así que añadir o quitar una hoja no deja nada que limpiar.
    **Quitarlo**: borrar los 3 archivos, quitar las 2 líneas de `index.html`, `npm run release`, novedad y `npm test` (ensayado en una
    copia: `npm run check` queda limpio y no queda ninguna referencia).

219. **Seis temas nuevos con versión clara y oscura; Laguna por defecto (v224)** (petición del usuario tras la presentación «Seis temas con
    carácter»: aplicar los 6 temas, Laguna como predeterminado y los 6 definidos en claro y en oscuro). `THEMES` de `js/core/theme.js` pasa
    a Laguna, Aurora, Señal, Terracota, Lavanda y Cobre (se quitan Sistema, Azul Acero, Naranja Obra y Verde Esmeralda; cualquier tema
    guardado que ya no exista pasa a Laguna). Cada esquema define ahora también `elevated` (`--surface-2`), `border` (`--border`) y
    `onAccent` (`--on-accent`, antes siempre blanco). En la presentación solo existía una variante de cada tema: se diseñaron las otras 6
    (Laguna oscuro en verde petróleo, Aurora claro, Señal claro con barra grafito y ámbar, Terracota oscuro, Lavanda oscuro, Cobre claro con
    barra espresso). Contraste comprobado en los 12 esquemas y en una prueba: texto ≥ 7:1, secundario, acento como texto y texto sobre el
    acento y los dos extremos del degradado ≥ 4,5:1. Por eso en los oscuros el acento es claro y el texto encima es oscuro (Aurora oscuro
    usa violeta claro `#A78BFA`: con `#8B5CF6` y texto blanco quedaba en 4,2:1). Varias reglas de `styles.css` ponían `color: #fff` fijo
    sobre `var(--accent)` (sección activa del menú, herramientas activas, barra del visor, «Listo», asa de comparar, icono de los avisos y
    de los tutoriales): ahora usan `var(--on-accent, #fff)`; los avisos de éxito/error/advertencia/info mantienen el blanco. `meta
    theme-color` y el manifiesto pasan al color de barra de Laguna oscuro (`#0D2221`). Se quitó el modo de prueba de paletas del nº 218
    (sus 3 archivos y las 2 líneas de `index.html`). Las pruebas de temas de `app.test.mjs` se rehicieron (6 temas, antiguos → Laguna,
    Señal oscuro con texto oscuro sobre amarillo, «Como el sistema», recarga). Lo que no se trasladó de la presentación: el coral de
    Laguna (los avisos y colores de estado siguen siendo los de siempre) y el aspecto plano sin manchas de color en PC (la app conserva
    su profundidad del nº 58).

220. **Visor 3D sin WebGL: reintento y explicación en lugar de error (v225)** (informe de ⚙ › Diagnóstico del usuario, v224, Edge 159 en
    Windows, `#/p/…/models`: «Promesa sin controlar · Error creating WebGL context» en `mountScene`). El navegador no pudo crear el
    contexto WebGL (típico con la aceleración de gráficos desactivada, la tarjeta en la lista negra del navegador o su proceso gráfico
    caído; los visores anteriores sí liberan su contexto al cerrar, `forceContextLoss`). `createRenderer` (en `model3d.js`) lo intenta
    una vez más sin suavizado y con `powerPreference: 'low-power'`; si tampoco, lanza un error marcado `noWebGL`, que el arranque del
    visor recoge: suelta el modelo IFC, quita el indicador de carga y muestra `noWebGLMessage()` (en PC: activar «Usar aceleración de
    gráficos cuando esté disponible» en Edge › Configuración › Sistema y rendimiento o Chrome › Configuración › Sistema y reiniciar;
    en el móvil: cerrar otras pestañas o apps con 3D y volver a abrir el navegador). No se registra como error de la app. Prueba nueva en
    `model3d.test.mjs` (teléfono y PC, con `getContext('webgl*')` devolviendo `null`; falla sin el arreglo). El otro error del informe
    (`sendWithPromise`, 05/12/2026) era de la v211 y quedó resuelto en el nº 206 (v212).

221. **Estados de Equipos en un desplegable con sus colores (v226)** (captura del usuario: la fila de botones de estado ocupaba media
    pantalla del teléfono). `views/equipment.js`: el botón «Estado» (mismo estilo que «Carpeta», `.eq-status-btn`) muestra el estado
    elegido con su color, su número y su porcentaje; con «Todos los estados», un anillo con el reparto de colores de la barra apilada
    (`conic-gradient`). El menú (`statusMenu`, `.eqs-item`) lista cada estado con su punto de color, número, porcentaje y una barrita de
    avance en su color. «Sin ubicar» sigue como botón aparte (se combina con el estado). El panel común de carpeta y estado pasa a
    `dropMenu`; centrar lo elegido movía también la página en el PC (`scrollIntoView`) y el panel quedaba lejos de su botón: ahora se
    desplaza solo la lista. Pruebas de `equipment.test.mjs` adaptadas al desplegable (colores, porcentajes y que la página no se mueva).

222. **Escala leída del plano (v227)** (pedido del usuario: «haz que pueda reconocer la escala del plano»; era la idea 2 de las del
    01/12/2026). `js/plans/planscale.js`: sobre el índice de textos del plano (`sheetTextIndex`: texto del PDF y, si se hizo, el del OCR)
    busca «1:N», «1/N» y «1=N» (también «1:1.000») sin cifras ni letras pegadas, para no confundir fechas (1/12/2026), «A1:50» ni ½"
    de tuberías. Una escala cuenta como rotulada si el mismo texto o uno vecino dice ESC/ESCALA/SCALE (une «ESCALA:» y «1:50» partidos);
    sin rótulo solo valen las habituales (≥ 1:10) y nunca se aplican solas. Se aplica sola (`auto`) la única del cajetín (abajo a la
    derecha o franja derecha) o, sin cajetín, la única rotulada; con «S/E», «Sin escala», «Indicadas» o varias sin una clara, ninguna.
    El visor (`viewer.js`), al abrir un plano sin escala y con permiso de edición, guarda `calibration { method: 'scale', auto: true,
    source }` con el ancho del papel del PDF (como la escala escrita a mano) y avisa con «Cambiar». Quitarla a mano marca
    `noAutoScale` en el plano para no volver a ponerla. La ventana «Escala del plano» muestra las escalas escritas (botones `.cal-pick`,
    la del cajetín marcada) y de dónde salió la automática. Limitación: se supone que el PDF está al tamaño de papel de la escala
    (un A1 a 1:50 reducido a A3 mediría la mitad); para comprobarlo, Calibrar sobre una cota. Prueba nueva `planscale.test.mjs`
    (teléfono y PC: cajetín 1:50 frente a detalle 1:20, pendiente 1:2 y fecha; quitarla no vuelve; hoja con 1:50 y 1:25 → elegir).

223. **Copia de seguridad en un solo archivo, para compartirla por WhatsApp (v228)** (pedido del usuario: «guardar las copias de
    seguridad como un solo archivo como se hacía antes, y poder compartirlo directamente por WhatsApp»). Causa de fondo: Chrome solo deja
    compartir con Web Share imágenes, audio, vídeo, texto y PDF (lista `kPermitted` de `chrome/browser/webshare/share_service_impl.cc`);
    un .zip no pasa `canShare`, así que «Compartir proyecto» (nº 128) en Android siempre acababa descargando en vez de abrir WhatsApp (su
    prueba simulaba un `canShare` que aceptaba todo). Solución: `js/backup/backuppdf.js` mete el .zip **dentro de un PDF de verdad**
    como adjunto (`/EmbeddedFiles`, sin comprimir, montado con trozos de Blob sin copiar el .zip en memoria), con una página A4 que explica
    qué es y cómo restaurarlo; la 3.ª línea `%PlanMark-backup zip=… len=…` dice dónde está el .zip y `unwrapBackup` lo saca al restaurar
    (`restoreFromZips` y `zipProjects`; un PDF normal da «es un PDF normal, no una copia»). Comprobado con pdf-lib, pdftotext y pdfdetach.
    ⚙ › Copia de seguridad tiene el bloque «En un solo archivo»: «Compartir copia…» (PDF por el menú del sistema; si preparar tarda y
    el navegador pide otro toque, `NotAllowedError` → aviso con «Enviar») y «Descargar copia (.zip)» (todo en un .zip, como antes).
    «Restaurar desde archivos» y «Recibir un proyecto» aceptan .pdf; el manifiesto añade PDF al share target. Pruebas: nueva en
    `devicebackup.test.mjs` (teléfono y PC) y `share.test.mjs` con un `canShare` como el de Chrome (falla con el .zip de antes).

224. **Copia compartida en partes de menos de 50 MB (v230)** (informe del usuario: captura con «No se pudo completar · Failed to execute
    'share' on 'Navigator': Permission denied» al tocar «Compartir copia…»). Causa: Chrome rechaza con `NotAllowedError: Permission
    denied` todo `navigator.share` cuyos archivos sumen más de 50 MB (`kMaxSharedFileBytes` en `third_party/blink/renderer/modules/
    webshare/navigator_share.cc`; en Android también `MAX_SHARED_FILE_BYTES`), y `canShare` no lo comprueba. Su copia completa pesa más;
    el aviso «Enviar» del nº 223 (pensado para la falta de toque) volvía a fallar igual. Solución: `backupPdfParts` (`backuppdf.js`) parte
    el .zip en trozos y envuelve cada uno en su PDF de menos de 50 MB (`part=NN/NN id=…` en la línea de PlanMark; adjunto `.zip.001`…);
    una copia que cabe sigue siendo un solo PDF. Si salen varias partes, una ventana (`sendParts`, `.bk-part`) tiene un botón por parte
    —cada `share` necesita su propio toque— que se marca al enviarla, y «Descargar copia (.zip)» como alternativa (WhatsApp › 📎 ›
    Documento admite archivos grandes). `unwrapBackups` une las partes al restaurar (en cualquier orden) y, si falta alguna, dice cuál
    («falta la parte 1: elige las 3 juntas»). «Compartir proyecto» con más de 50 MB lo descarga y lo explica. Prueba nueva en
    `devicebackup.test.mjs` (teléfono y PC; límite reducido con `self.__PLANMARK_SHARE_MAX` y un `share` que rechaza como Chrome).

225. **Rediseño «Grafito»: aspecto sobrio, sin transparencias y solo claro/oscuro según el dispositivo (v231)** (pedido del usuario:
    «que la interfaz no se vea así tan hecha por IA, utiliza colores más sobrios y sin transparencia, y solo 2 temas predeterminados con
    el sistema del dispositivo», con ejemplos antes; de A Grafito, B Acero y C Hormigón eligió la A). Se cambió en origen, no con una
    capa encima: `styles.css` pasó de 3316 a unas 2800 líneas al quitar cristal (`backdrop-filter`), degradados, manchas de fondo,
    brillos, inclinación 3D (`js/core/fx.js`, borrado), giros y desenfoques de ventanas y pantallas, tarjetas de inicio teñidas (nº 105,
    107) y paneles flotantes (nº 59). Los colores están en `:root` de `styles.css` con `@media (prefers-color-scheme: dark)`: ya no hay
    hoja `#theme-vars` ni script antes de pintar; `theme.js` solo borra las claves de los temas anteriores (un «claro» o «oscuro» fijo
    ya no manda) y guarda el color de las barras para el manifiesto; `theme-color` va en dos `<meta>` con `media`. Desaparecen los
    seis temas (nº 219), ⚙ › «Apariencia y temas» y el color por persona (el dato `color` se conserva y se ignora). Radio 6 px, sombras
    solo en lo que flota (`--shadow-sm`, `--shadow-lg`), resumen del Panel en una franja, lista de tareas del móvil en un bloque, estado =
    punto y texto, iconos de línea en vez de emojis y en la Configuración (`appicons.js`), menú lateral pegado al borde, cámara con
    controles opacos y capas y enlaces del visor en tonos neutros. Prueba nueva en `app.test.mjs` (teléfono y PC): sigue al dispositivo
    con restos de un tema fijo, contraste en los dos esquemas y ninguna barra, tarjeta o botón translúcido, con desenfoque o degradado.

226. **Visor 3D: Esc y atajos mientras una ventana termina de cerrarse (v232)**: la CI de la v231 falló en `measure3d.test.mjs` (152 de
    153) esperando que Esc saliera de la medición. El teclado del visor (`onKey`, `model3d.js`) se ignoraba si había un
    `.modal-backdrop`, también durante los 190 ms de su animación de cierre: ahora no cuentan las capas con `.closing`. La prueba pulsa
    Esc con una ventana cerrándose (falla sin el arreglo). El fallo de la papelera de la CI de la v230 no se repitió en la v231.

227. **Aspecto «Marino y plata» y vuelta de Apariencia con dos opciones (v233)**: tras ver las propuestas (A, B y C, y la B con seis
    colores en lugar del arena), el usuario eligió la **B con plata**. Encabezados `#171a4a` con línea `#c5cad6` (`--bar`, `--silver`) en
    claro y en oscuro, todos en un solo bloque al final de `styles.css`: `.topbar`, `.appbar`, `.viewer-toolbar`, `.sidebar-head`,
    `.m3d-bar`, `.modal-head`, `.drawer-head` y el título del menú ⚙. Fondo blanco `#ffffff` o casi negro `#0c0c10`. Los paneles que flotan
    sobre el plano (barra de herramientas, versión, páginas, buscador) pasan de `--bar` a `--surface`/`--text`. Variables nuevas: `--silver`,
    `--fill` (plata más oscura en claro, para las barras de avance), `--bar-hover`, `--side-on-icon`. La ficha de tarea pierde la franja de
    color de arriba (el estado se ve en el punto). **Tema**: ⚙ › Apariencia (`#/config/apariencia`), Claro u Oscuro, clave
    `obraplan.apariencia` (se sincroniza y se restablece con las preferencias); sin elegir manda el dispositivo. `index.html` pone
    `data-theme` antes de pintar para que no haya destellos. `theme-color` y el manifiesto son siempre el azul. Prueba: `aspecto:` de
    `app.test.mjs` (elección, recarga con el dispositivo al revés, restablecer, contrastes y encabezados azules en los dos temas).
    El encabezado mide 3 px más y destapó un toque de `measure3d.test.mjs` justo en el borde muro/ventana: ahora va dentro del muro.
    La CI falló una vez en «tutoriales» (`page.reload` cancelado por el `history.back()` aún en curso de la capa cerrada): la prueba espera
    ahora a que `history.state.ovl` desaparezca antes de recargar.

228. **Colores del icono, dos combinaciones a prueba, e iconos de Configuración en color (v234)**: el usuario pidió un ejemplo con los
    colores del icono de la app y, tras ver dos, tener ambas dentro para decidir. Sustituyen a la plata (nº 227). `:root` = «marino»
    (encabezado `#012357`, línea, «+» y avance amarillos `#eec14f`, por defecto) y `:root[data-colors="azul"]` (encabezado `#023e96`, línea
    y sección abierta celestes, «+» naranja `#d9480f`). Clave `obraplan.colores` (se sincroniza y se restablece); `index.html` pone
    `data-colors` antes de pintar; `theme-color` y el manifiesto siguen al encabezado. `--silver` pasa a `--bar-line`; nuevas `--fab` y
    `--on-fab`. `appicons.js` recupera los dibujos y colores de antes del nº 225, con el recuadro liso. **Cuando elija**: dejar sus valores
    en `:root` y quitar `data-colors`, `obraplan.colores`, `currentColors`/`setColors`, el bloque «Colores (a prueba)» y `.colors-demo*`.

229. **Tarjetas con el borde marcado y del color del tema (v235)**: a petición del usuario (captura de Planos con las tarjetas casi sin borde).
    Variable `--card-line` por combinación y tema (marino `#3f6397` / oscuro `#a98d45`; azul `#3d86cf` / oscuro `#5a93bd`), 1,5 px, en una
    sola lista al final de `styles.css` con todas las tarjetas; también la línea entre la miniatura y el nombre del plano y la de la
    carpeta abierta. Los separadores y campos siguen con `--border`. Se conservan los bordes con significado (aviso de copia, zona de
    peligro, lado izquierdo de los equipos). La prueba `aspecto:` lo comprueba en Inicio, Panel, Planos y Tareas, en claro y en oscuro.

230. **Borde gris pegado tras un toque (v236)**: la CI de la v235 encontró la tarjeta del proyecto sin el borde del tema. En táctil, `:hover`
    se queda activo tras el toque y `.project-card:hover` ponía `--muted`; en local la prueba medía a mitad de la transición y no lo veía.
    Los efectos al pasar el ratón de las tarjetas van ahora en `@media (hover: hover) and (pointer: fine)` con `--accent`. La prueba espera
    a que acaben las transiciones (así falla siempre sin el arreglo).

231. **Respuesta inmediata, esquinas redondeadas y sin bordes marcados (v237)**: al usuario no le gustó el nº 229 («quítale lo de los
    bordes… más redondeados… necesito que la app sea rápida y precisa»).
    - **Bordes**: se quitó `--card-line` y su lista; vuelven a `--border` (se queda el `:hover` solo con ratón del nº 230).
    - **Causa de la lentitud**: View Transitions congelaba la pantalla mientras animaba y **se perdían los toques** (0 de 8 atendidos en la
      prueba). Se quitó: `navigate.transition` pinta la pantalla nueva directamente y el CSS (`view-in`, `--nav-x`/`--nav-y`) la acompaña
      0,15 s sin bloquear. Medido con CPU ×4 más lenta, hasta poder tocar: Panel 455 → 110 ms, Tareas 447 → 46, Planos 427 → 38, abrir un
      plano 734 → 85, Inicio 352 → 26; 8 de 8 toques atendidos.
    - **Tiempos**: lo que entra, 0,15 s como máximo; lo que se cierra, 0,1 s (CSS y los `setTimeout` que quitan la capa, a la par); listas de
      equipos sin aparición escalonada; botones sin transición al pulsar; carpetas de Planos se abren sin animación.
    - **Esquinas**: `--radius-sm` 7, `--radius` 10, `--radius-lg` 14, `--radius-xl` 18 px en lugar de los 6 px fijos (los pines del plano no cambian).
    - Pruebas nuevas `respuesta:` (teléfono y PC).

232. **Azul liso, sin raya debajo (v238)**: a petición del usuario (captura de Planos en PC) se quitó la línea amarilla/celeste de todos los
    encabezados (barras, menú lateral, visor, visor 3D, ventanas, ficha de tarea, menú ⚙) y de los botones principales, en los dos temas y
    las dos combinaciones; también en las muestras de ⚙ › Apariencia. `--bar-line` queda solo para el contorno del foco con teclado.
    En oscuro, `.btn-primary` pasa de celeste a azul (`#1a61c2`, texto blanco). La prueba `aspecto:` comprueba las dos cosas.

233. **Escala general de los planos del proyecto (v239)** (pedido del usuario: «en la configuración de un proyecto, me permita colocar escala
    general para todos los planos […] introduciendo una medida real, generalmente usando las columnas»). Ajustes del proyecto › tarjeta
    «Escala de los planos»: «Medir en un plano» (elige el plano y abre el visor con Calibrar puesta: `?calibrate=general&back=…`), línea entre
    dos columnas, medida real y se guarda en `project.planScale = { n, written, sheetId, sheetName, reference, by, at }`. También «Escribir
    1:N» y «Quitar». Se guarda la **escala 1:N**, no los metros por ancho, porque así vale para papeles de otro tamaño (A3 y A1); la medida a
    mano se ajusta a la escala habitual (o a la del cajetín) si queda a menos del 1 %. Un plano de imagen no tiene papel conocido: su escala
    general (`mPerPx`) solo vale para imágenes del mismo tamaño, y Ajustes lista los planos que quedan sin escala.
    Qué escala manda (`calibrationOf` en `planscale.js`): la puesta a mano en el plano → la general → la leída del cajetín. La general **no se
    copia a los planos** (al cambiarla cambian todos, y los nuevos ya la usan). Si el cajetín de un plano dice otra, el visor lo avisa una vez
    por sesión con «Usar 1:20» (con PDF reducidos conserva la proporción: `differentScale`). La del plano se cambia en su menú ⋮ › «Escala del
    plano» (nuevo) o en el botón «Escala» de medir, con «Usar la escala general» para volver. La ventana de medir enseña la escala que
    resulta mientras se escribe y, al administrador, «Usar para todos los planos del proyecto». Ventanas y tarjeta en `views/scaledialogs.js`
    (salen de `viewer.js`); la exportación a PDF usa la misma regla. Solo el administrador cambia la general. `settings.js` guardaba el
    proyecto desde la copia leída al entrar: ahora usa `ctx.project`, para no borrar la escala recién puesta. Prueba nueva en
    `planscale.test.mjs` (teléfono y PC: medir en un A3, A1 sin ancho guardado, plano que dice 1:20, cambiar la general y volver a ella). `memory.test.mjs` contaba las escuchas a los 300 ms y la app las suelta a los 400: fallaba con la máquina cargada (también en la v238); ahora espera a que bajen.

234. **Metrados, de vuelta como función beta (v240)** (pedido del usuario tras probar la escala general: «ahora sí aplica lo de metrar pero avisa
    que es una función beta»). Recuperado del commit `0d42808` (nº 201-203): `js/plans/runs.js`, `js/plans/viewerruns.js`,
    `js/views/metrados.js`, botón de la regla y barra del visor, sección del menú, estilos y prueba. Los recorridos y partidas guardados
    antes de la v209 vuelven a verse. **Aviso de beta**: etiqueta `.beta-tag` en el menú lateral (`NAV … beta: true`), en el título y en el menú
    de la regla; tutorial «Metrados (beta)» la primera vez que se abre ese menú (siempre, como «Recortar»), y una línea fija en la pantalla
    con enlace a Enviar comentarios. Cambios respecto a la versión quitada:
    (a) los metros usan `calibrationOf` (escala propia → **general del proyecto** → cajetín, nº 233), así que no hay que calibrar plano por
    plano; sin escala, la barra ofrece «Sin escala · Ponerla». (b) **Fallo encontrado**: en táctil, el toque que abría la ficha de un recorrido
    pulsaba también el botón que aparecía bajo el dedo («Pintar avance», «Marcar todo…» o «Eliminar»); posible motivo del «no funciona muy
    bien». Arreglado en `modal()` para toda la app: se descartan los clics cuyo `pointerdown` no empezó dentro de la ventana. (c) En
    horizontal el menú se salía de la pantalla: se ancla a la barra y se desplaza por dentro. (d) Nombres de plano largos: bajan de línea en
    «Por plano» (la captura del nº 203). (e) Radios, sombras y colores según los nº 225-231. **Pendiente** igual que en el nº 201: tramos
    verticales entre plantas. Quitar la etiqueta beta cuando el usuario lo dé por bueno.

235. **Icono propio para Metrados (v241)** (pedido del usuario: «debe ser diferente al de medir el plano»): icono `tape` (wincha o flexómetro) en el
    botón del visor, su menú, el menú lateral, la pantalla vacía y el tutorial. La regla (`ruler`) queda solo para medir y para la escala.

236. **La escala solo la pone el usuario (v242)** (pedido: «que deje de leer automáticamente la escala del plano, que deje la configuración manual
    del usuario es mejor»). Quitado todo lo del nº 222 y sus restos del nº 233: la escala que se aplicaba sola al abrir un plano, el aviso
    «Este plano dice 1:20», las escalas sugeridas en «Escala del plano» y la comparación con el cajetín al medir (`detectScale`,
    `differentScale`, `.cal-pick`). `calibrationOf` queda en: la propia del plano → la general del proyecto → ninguna. Las que la app ya
    había guardado (`calibration.auto`) no se borran, pero **se ignoran** (mezclarían medidas sin comprobar con las del usuario): esos planos
    pasan a «Sin escala» si no hay general. `noAutoScale` y `planScale.written` ya no se usan.

237. **Auditoría interna de procesos y código (v243)** (pedido del usuario: «crea un prompt para realizar una auditoría interna de procesos y de
    codificación siguiendo los estándares internacionales, corrige y haz un informe breve»). Prompt reutilizable en `docs/prompt-auditoria.md`;
    informe en `docs/PlanMark-auditoria-2026-12.pdf` (`node scripts/auditoria-pdf.mjs` desde `docs/auditoria-2026-12.html`).
    **Servidor** (pruebas en `server/test/security.test.js`, las 6 fallan con la v242): (a) **crítico**, `serveStatic` miraba la primera carpeta
    antes de resolver la ruta: `/js/..%2fdata%2fobraplan.db` entregaba la base de datos (CWE-22); ahora se resuelve y luego se mira. (b) La IP
    tras un proxy era la **primera** de X-Forwarded-For, que escribe el cliente: ahora se cuenta desde el final y `TRUST_PROXY` es el número de
    proxies. (c) `guardedVerify`: el intento se cuenta antes de calcular la contraseña (en paralelo pasaban todos) y también al confirmar la
    contraseña con la sesión abierta (clave `yo:<id>`, aparte de la del acceso). (d) scrypt con p=5 (OWASP), coste escrito en el hash
    (`scrypt$N$r$p$sal$hash`); los antiguos se renuevan al entrar. Cada contraseña cuesta ~170 ms en vez de ~35: `npm start` calcula hasta
    4 a la vez (`hashSlots`), así que **las cifras de inicio de sesión del nº 217 ya no valen** (las de sincronizar, sí). (e) JSON de 256 KB como
    máximo salvo `/sync` y `/backups/check`. (f) `mergeTask` admite comentarios mal formados (antes, 500 para siempre en esa tarea) y `rev` debe
    ser entero. (g) Registros con email recortado, fallos de contraseña y cambios de acceso. (h) Cabeceras: X-Frame-Options,
    Permissions-Policy, Referrer-Policy, HSTS tras un proxy https.
    **App** (`tests/e2e/security.test.mjs`): un proyecto recibido y manipulado metía HTML en el visor (color de una partida). `cleanCodes` de `db.js`
    quita `"'<>` y la comilla invertida de ids, colores y números en `db.put`/`applyRemote`; y **política de seguridad (CSP)** puesta por el primer
    script de `index.html` (no en la vista previa de Claude): solo scripts propios, los de Google y el importmap por su huella (`npm run check` la
    comprueba). La ventana de imprimir un parte hereda la política: se imprime desde la app en lugar de con un script dentro. Accesibilidad
    (axe-core, 13 pantallas): enlaces subrayados dentro de frases, `button.link` de 24 px y nombre del campo Categorías.
    **Procesos**: CI con `permissions: contents: read`, `npm audit --audit-level=high` y comprobación de que `vendor/` sale igual de los paquetes
    oficiales. **Pendiente**: verificar el email al registrarse (quien conozca el email de un invitado puede registrarse con él y recibir su
    acceso), límite de espacio por proyecto, política de privacidad y licencia, acciones de GitHub fijadas por commit, partir `viewer.js` y
    `model3d.js`, ciclos `db↔sync` y `appsettings↔diagnostics↔feedback`.

238. **La copia se lee en otro teléfono llegue como llegue (v244)** (el usuario: «descargué una copia de seguridad, quería implementarla en otro
    teléfono y no lee el archivo»; sin nombre del archivo ni mensaje, así que la causa exacta está **por confirmar**). Encontrado: «Importar» de la
    pantalla de inicio, lo primero que se ve en un teléfono nuevo, solo aceptaba .zip/.json (`accept`) y un archivo: la copia de compartir (PDF,
    nº 223, o sus partes, nº 224) salía en gris o daba un error en inglés. Ahora los tres sitios (inicio, ⚙ › Copia de seguridad y «Recibir») usan
    `restoreFromZips` con varios archivos, **sin `accept`** (Android pone en gris los tipos que no reconoce) y miran el contenido, no el nombre.
    `readZip` lee además .zip recomprimidos por otra app (deflate, dentro de una carpeta) y un .zip con las copias dentro (`openCopies`), y dice
    si el archivo está cortado, si no es una copia, si falta espacio o si el sistema no lo dejó leer (antes, siempre «no es una copia válida»).
    `download()` mantiene la dirección 60 s (antes 0,5 s). `restoreFromZip` y `unwrapBackup` desaparecen. Pruebas: `restoreany.test.mjs`.

239. **Tareas y buscador en el modelo 3D (v245)** (propuesta de mejoras del 3D; el usuario: «empieza por el 1 y 2»).
    **Tareas** (`js/models3d/modeltasks.js`): la tarea lleva `modelId` y `modelPin` `{ p, el, name, cam, clip }`, en coordenadas del propio modelo
    (`holder.worldToLocal`): el pin aguanta el cambio de eje vertical. Se crean con «Tarea» en el panel del elemento o tocando un punto (botón del pin);
    el piso va en «Ubicación». Los pines son HTML colocados tras cada dibujo (`place`), se ven siempre (aunque los tape una pared) y desaparecen en la
    parte cortada. La ficha se abre encima del visor (z-index 59) y «Ver en el modelo» recupera cámara, corte y elemento; si algo tapa el punto, se
    atenúa lo demás. Desde Editar: reubicar, quitar o ubicar una tarea existente. `openModel` pasa las tareas al visor como puente (sin importar vistas
    desde `models3d/`) y la pantalla de debajo se refresca al cerrar. Lista (filtro «En un modelo 3D»), CSV e informe fotográfico lo muestran. La foto se
    añade en la ficha, como en las demás tareas.
    **Buscador** (`js/models3d/modelsearch.js`, Ctrl + F): sin tildes, «600 × 400» = «600x400», «VEX03» = «VEX-03», un número suelto es ese número,
    sinónimos de obra (ducto/conducto, columna/pilar); si no está en nombre, tipo, marca, piso o sistema, busca en todas las propiedades. Árbol por pisos,
    sistemas y tipos (IFC) o por capas (FBX/GLB: esos formatos no traen pisos ni sistemas). `extractIfcProps` lee ahora la planta de cada elemento
    (también a través de conjuntos) y sus sistemas (`IfcRelAssignsToGroup`). Atenuar: un solo material casi transparente y lo resaltado, opaco, dibujado
    después; con `flatShading`, porque el IFC no trae normales y salía negro. El edificio de ejemplo escribe sus sistemas (los ya creados no los tienen:
    borrarlo y crearlo de nuevo). `isolate` admite grupos. Al restaurar una copia se renuevan también `modelId` de
    las tareas y `thumbId` de los modelos (esto último ya fallaba: la miniatura se perdía). Pruebas: `modeltasks.test.mjs` (5; IFC en teléfono y PC, y GLB).

240. **Proyecto de prueba 3D: planos del modelo y tareas reflejadas en ellos (v246)** (el usuario: «crea los planos del 3D en un proyecto de prueba…
    así podré ver las tareas creadas en el 3D reflejadas en los planos»). Botón en la pantalla de inicio (`#demo3d`; con proyectos se oculta si ya existe,
    `project.sample = 'torre3d'`). `js/project/modeldemo.js` crea la Torre Mirador, un PDF vectorial de 10 páginas (`js/models3d/sampleplans.js`: A2 a 1:75,
    corte a 1,20 m, con ejes, cotas, rótulos y leyenda, dibujado con los mismos elementos del IFC), escala general 1:75 y 5 tareas de ejemplo.
    **Unión plano-modelo** (`js/models3d/modelplans.js`): `sheet.fromModel = { modelId, storey, z, m }`; `modelPin.site` guarda el punto en metros del IFC
    (el lector desplaza el modelo: `ifc.origin`, de `GetCoordinationMatrix`), y `planSpot` da la hoja y la posición. La tarea queda ubicada de verdad en
    ese plano (`sheetId`, `x`, `y`): listas, informe y «Ver en plano» funcionan sin cambios. Manda el piso del elemento; si el punto está a otra altura,
    el plano de esa altura. Reubicar en el 3D mueve también el pin del plano; al revés no (de un plano no sale la altura). `importProject` renueva
    `fromModel.modelId`. Planos propios: aún no se pueden unir a un modelo (faltaría marcar dos puntos comunes). Pruebas: `modelplans.test.mjs`.

241. **Fuera las tareas en el modelo 3D y los planos del modelo (v247)** (el usuario: «no siento que sea de mucha utilidad, mejor quita estas últimas
    modificaciones que hicimos del 3D, lo de las tareas y lo de los planos»). Se quitan enteros el nº 240 (proyecto de prueba 3D, planos por piso) y la
    parte de tareas del nº 239 (pines, «Ver en el modelo», filtro y columna de Tareas, línea del informe). Se conservan el buscador con árbol por pisos,
    sistemas y tipos, porque no lo nombró, y el arreglo de `importProject` que mantiene la miniatura del modelo al restaurar. Sin migración: las tareas
    creadas en el 3D siguen como tareas normales (con su plano, si lo tenían) y `modelId`, `modelPin` y `sheet.fromModel` se ignoran; el proyecto de
    prueba ya creado es un proyecto normal, que se borra desde su menú. Para recuperarlo: commits `7beb4a5` y `3292fe1`.

242. **La Torre Mirador es el proyecto de ejemplo y su 3D solo está ahí (v248)** (el usuario: «ese modelo 3D no debe aparecer dentro de todos los
    proyectos, sino solo en el de prueba con sus planos… ese proyecto debe ser el predeterminado»). `js/project/modeldemo.js` (`createDemoProject`)
    vuelve del nº 240 sin las tareas dentro del 3D: modelo, 10 planos (`sampleplans.js`), escala general 1:75 y 9 tareas normales puestas en los planos,
    con fechas repartidas. Sustituye a «Oficinas Centro Norte» en «Cargar proyecto de ejemplo» y en la bienvenida; con otros proyectos, el botón sale
    bajo la lista mientras no exista (`project.sample === 'torre3d'`, que también lleva el creado con la v246). En Modelos 3D ya no hay botón de ejemplo.
    Lo ya creado no se toca. El ejemplo antiguo queda solo para las pruebas (`tests/e2e/fixtures/demoproject.mjs`, lo usa `loadDemo`: pequeño y rápido).
    Pruebas: `demoproject.test.mjs`.

243. **Deslizar entre planos sin paradas (v249)** (el usuario: «efectos un poco extraños, como si se paralizara por un breve período… que sea lo más
    fluido que puedas»). Causas: (1) al 80 % de la animación se rehacía toda la pantalla (`app.innerHTML`) y hasta montar el visor nuevo se ignoraba el
    dedo: de 3 deslizamientos rápidos solo contaban 2; (2) el vecino era la imagen completa (16 Mpx, 64 MB), que se descodificaba al empezar el gesto y
    otra vez al llegar; (3) curva y duración fijas, ajenas a la velocidad del dedo; (4) pines y anotaciones aparecían de golpe al llegar.
    Ahora (`js/plans/sheetnav.js`, rehecho): fila de planos con los vecinos ya colocados a los lados (`.sheet-peek`); animación con `el.animate` sobre
    `translate` (compositor), que sale con la velocidad del dedo y frena sin rebote (150-280 ms; sustituye a los 250 ms fijos del nº 168). Se puede coger
    en marcha (`freeze`) o encadenar pasos; el visor solo se monta con la fila quieta y sin dedos (`settle`). Mientras tanto, `isBusy()` hace que un toque
    no actúe sobre el plano anterior (gesto `waiting`). **Vista ligera** (`sheetpreview.js` + `previewworker.js`): lienzo al tamaño exacto de pantalla
    hecho en un worker, 6 en memoria. **Llegada** (`mountArrival`): ese lienzo pasa al visor nuevo (desde el nº 245 se queda debajo de la imagen
    completa, que se pinta cuando el plano lleva quieto 0,6 s o se amplía); las anotaciones y pines del vecino (`.stage-ghost`) se cambian por los propios a la
    vez. `route()` conserva la pantalla y solo cambia el visor. La capa del plano se guarda pintada con el plano entero (`.stage.still`) y se suelta al
    ampliar (si no, borroso). Las anotaciones del proyecto se leen una vez al abrir, no tres. Pines comunes en `sheetpins.js`.
    `.viewer-canvas` lleva `overflow: clip`: con `hidden`, los vecinos de los lados lo hacían desplazable al enfocar algo y los toques caían corridos.
    Medido con la CPU ×4 y ×6 y planos de 16 Mpx: los 3 pasos rápidos cuentan y ningún trabajo largo cae durante el movimiento (el que queda, ~58 ms a ×6,
    con el plano ya quieto); con 300 anotaciones por plano, sin destellos (`Page.startScreencast`). Pruebas: `swipe.test.mjs`.

244. **El nombre y las barras no parpadean al pasar de plano (v250)** (el usuario: «solo cambia la última parte del nombre… pero se actualiza todo
    (parpadea)… haz que solo cambien las letras del nuevo nombre»). Medido comparando fotogramas: el nombre centrado se recolocaba 0,3 px con cada
    texto (se repintaba entero), el visor nuevo traía otro nombre y otras barras, y lo que flota sobre el plano cambiaba de capa al empezar y terminar la
    animación. Ahora el nombre (`js/plans/sheetname.js`) es una pieza de `#view` (`.stc-host`, del tamaño del lienzo) que **no se rehace**: `swapViewer`
    cambia solo `.viewer`, y `set()` escribe en el mismo nodo de texto. Borde izquierdo en px enteros que se conserva entre nombres que empiezan igual
    (se recentra si queda a más de 14 px del centro), cifras de ancho fijo (`tabular-nums`) y texto alineado a la izquierda. Nombre, barra de arriba,
    versión, herramientas y páginas tienen capa propia siempre (`will-change: opacity`; no `transform`, que cambia la referencia de los `fixed`).
    Resultado: en todo el paso solo cambia el recuadro de la cifra (9×12 px). Como el nombre ya no está dentro de `.viewer-canvas`, las reglas que lo
    ocultan van con `:where(#view):has(…)`. De paso: con nombres largos ya no pisa la versión (PC y horizontal) y en vertical caben 4 líneas. Prueba en `swipe.test.mjs`.

245. **Sin destello al empezar a ampliar (v251)** (el usuario: «pule ese parpadeo al hacer zoom inicialmente sobre un plano, no ocurre siempre»).
    Causa probable (no se reproduce en Chromium sin interfaz, ni con poca memoria): al cambiar la escala se vuelve a pintar la hoja y Chrome descodifica
    otra vez la imagen de 16 Mpx si la había soltado; mientras tanto no la dibuja y se ve el fondo blanco. Ahora la vista ligera del nº 243 (lienzo a tamaño
    de pantalla, con su textura propia, que no hay que descodificar) se queda **siempre debajo** de la imagen (`canvas.sheet-base`, antes `.sheet-cover`
    encima y retirada a los 0,6 s, otro momento con posible destello). Los planos abiertos desde la lista también la reciben. Comprobado ocultando la
    imagen completa: el plano se sigue viendo igual. Si aún parpadea en su teléfono, mirar el cambio del lienzo `.hires`. Prueba en `swipe.test.mjs`.

246. **Textos que se salían de su tarjeta (v252)** (captura del usuario de ⚙ › Fotos y cámara: «verifica todos los textos que estén así dentro de la
    app»). Causa: `.check-label` llevaba `white-space: nowrap`; la frase del sello de fecha medía 550 px y ensanchaba toda la pantalla. Quitado de la regla
    general (y los parches que lo anulaban en tres sitios). Para encontrar el resto, un recorrido automático abrió cada pantalla, pulsó sus botones y los de
    las ventanas que salían (~230 estados por tamaño: 384×832, 360×740 con letra ×1,3, 832×384 y 1440×900) con nombres muy largos y sin espacios.
    Corregido: Equipo (nombre, empresa y correo), lista, tablero y filtros de Tareas, tarjeta de proyecto, títulos y textos de ventanas, «Eliminar proyecto»
    (`.pdel` en rejilla sin mínimo), «Compartir proyecto», botones con frases en ⚙ y ventanas, y `.seg-choice` con letra grande. Lo que se recorta con «…» es
    a propósito. Prueba nueva `overflow.test.mjs` (todas las pantallas con nombres largos, en teléfono de 360 px y en PC).

247. **Copia de seguridad con solo dos opciones (v253)** (el usuario: «existen muchas opciones, confunden a cualquiera… solo 2 opciones, la de guardar en
    local y otra la del servidor (en proceso de implementación)»). Había cinco bloques y hasta doce botones. Ahora:
    - **En este dispositivo**: «Guardar copia» (siempre completa y en un solo archivo: basta ese para restaurar), «Compartir copia» (nº 223-224),
      «Restaurar copia» y la casilla «Guardar los cambios sola cada día» (copias de solo cambios del nº 210; la hora ya no se elige: se respeta la
      guardada, 21:00 si no). La carpeta espejo ya no se ofrece; quien la tenía la sigue usando y puede pasar a Descargas. «Restaurar desde una carpeta»
      solo sale en PC o si había carpeta.
    - **En el servidor**: etiqueta «En proceso», sin botones. El código del nº 209 sigue entero: se abre con `serverOpen()` de `backupui.js` (clave
      `obraplan.serverBackup` = '1', la usan las pruebas) y sigue visible para quien ya estaba conectado o en modo equipo.
    - **Google Drive, quitado** (nunca llegó a activarse por falta del ID de cliente): `drivebackup.js` → `backupstate.js` con solo el estado, y sus dominios
      fuera de la CSP. Si se retoma, el código está en el commit de la v252 (`7252551`).
    - De paso: la prueba de textos largos (nº 246) falló en la CI, donde la letra es más ancha: el selector de gráficos del Panel ensanchaba la página 32 px.
      Corregido, y la prueba ahora ensancha la letra a propósito.

248. **Tutoriales en vídeo (v254)** (el usuario: «son demasiados, y cuando los usuarios los presionen deben ver algo parecido a un vídeo corto del
    funcionamiento»). De 22 guías de texto por pasos a **9 vídeos** de 8-20 s (planos, tareas, anotar, medir, fotos, equipos, modelo 3D, copia, metrados)
    más el de «Recortar resaltado», que solo se abre desde su herramienta. Son grabaciones de la app real con el dedo dibujado y una frase debajo que
    cambia con el vídeo; se repiten solos, se paran al tocarlos y Atrás, Escape o tocar fuera los cierran.
    - **Se graban con `npm run tutoriales`** (`scripts/tutoriales.mjs`; `-- medir copias` solo esos): Playwright hace los gestos en la «Torre Mirador»,
      `Page.startScreencast` captura y ffmpeg codifica a WebM VP9 720×1440 (4,4 MB en total). Las frases (`t.say`) y sus segundos van a
      `js/core/tutcues.js`, generado. La cámara simulada enseña una imagen del modelo 3D. Se codifica al final, no a la vez: si no, la app va a saltos.
    - Los vídeos **no van en `SHELL`** (no se descargan sin pedirlos). El reproductor los pide enteros con `fetch` y no con `src`: así no hay peticiones por
      trozos (206, que la caché rechaza) y el service worker los guarda para verlos después sin conexión.
    - Quitado: pasos, foco sobre los botones, ejemplo animado (`tutdemos.js`) y las opciones de «mostrar solos» y «mostrar otra vez». Los avisos de función
      beta/experimental siguen: su vídeo sale la primera vez con una nota.
    - De paso: la CI de la v253 falló porque leer de IndexedDB una carpeta del almacenamiento privado tumba su Chromium (nº 215); la prueba de la carpeta
      espejo ahora la entrega sin pasar por la base de datos.

249. **Tutoriales en el inicio (v255)** (captura del usuario con el hueco marcado bajo «Cargar proyecto de ejemplo»). Botón «Tutoriales» en `.home-more`,
    debajo de los proyectos (se queda aunque el de ejemplo ya esté cargado), y también en la pantalla sin proyectos. Lleva a ⚙ › Tutoriales; Atrás vuelve.

250. **Novedades, quitado (v256)** (el usuario: «borra ese ítem de novedades, no es necesario en la app»). Fuera el apartado de ⚙, el aviso «PlanMark se
    actualizó… Ver novedades» que salía tras cada actualización, `js/core/changelog.js` y la obligación de escribir novedades en cada versión. Se queda
    «Enviar comentarios». Las claves `obraplan.feedbackMarks` y la de última versión vista se ignoran. La lista de lo hecho sigue en este archivo.

251. **Invitaciones por proyecto, con correo y rol, y confirmación del correo (v257)** (el usuario: «la invitación solo debe ser por proyecto… con el correo de
    la persona y ahí mismo designarle su rol… los invitados no podrán cambiar»). Solo modo equipo; en local sigue «Compartir proyecto» (copia).
    - **Invitar** (`js/project/invites.js`): en Equipo › Acceso al proyecto y en el ⋮ del proyecto. Correo + rol (obligatorio) → correo con el enlace y botones
      para compartirlo o copiarlo. Cada invitación es de un proyecto, un correo y un rol, dura 7 días y se gasta al usarla; reenviarla la renueva y el enlace
      anterior deja de valer. **Quitados los enlaces que servían para cualquiera** (tabla `invite_links`, se ignora). Invitar a quien ya tiene cuenta ya no
      lo mete directamente: le sale en su inicio con «Unirme» o «Rechazar».
    - **Rol**: sale siempre de la invitación guardada en el servidor. Solo un administrador lo cambia, y nadie el suyo (tampoco un administrador).
    - **Confirmar el correo**: código de 6 cifras (30 min, 5 intentos) al registrarse y al cambiar el email, que no se aplica hasta confirmarlo. Sin
      confirmar no se accede a nada. Cierra el fallo de la auditoría (nº 237): registrarse con el correo de un invitado ya no da acceso. Una cuenta sin
      confirmar no bloquea a la dueña del correo: al registrarse ella, se sustituye.
    - **Contraseña olvidada**: «Enviarme un código por correo».
    - **Correos** (`server/mail.js`): SMTP propio sin dependencias, siempre cifrado, con `SMTP_URL`, `MAIL_FROM` y `APP_URL`; topes por hora para no llenar
      buzones ajenos. Sin `SMTP_URL` no se exige confirmar y la invitación se acepta solo con su enlace personal y ese mismo correo.
    - De paso: al unirse a un proyecto que aún no había bajado al dispositivo, la app volvía al inicio (ahora «Descargando el proyecto…»); «Acceso» se reintenta
      solo mientras el proyecto sube; iniciales legibles en la barra; `tutoriales/` faltaba en el `Dockerfile`.
    - Pruebas: `server/test/invites.test.js` y `tests/e2e/invites.test.mjs` (dos personas, teléfono y PC). Falta probar con un proveedor de correo real.

252. **Propietario del proyecto e invitados en el Equipo (v258)** (el usuario aceptó las dos propuestas del nº 251). Modo equipo.
    - **Propietario** (`memberships.owner`): quien crea el proyecto. Ningún administrador puede quitarlo ni cambiarle el rol, y **solo él puede eliminar el
      proyecto** (antes, cualquier administrador). Si borra su cuenta, pasa al administrador más antiguo; los proyectos anteriores lo reciben igual al abrir la
      base de datos (`CLAIM_OWNER`). A quien intente eliminarlo sin serlo, el servidor le devuelve el proyecto entero (cursor a 0).
    - **Equipo**: al aceptar la invitación, el servidor crea su ficha (nombre y correo) si no había una con ese correo; `selfOf` la enlaza con su perfil.
    - De paso: cambiarle el rol a alguien no se veía en su pantalla hasta recargar; ahora se repinta sola (`setProjects` → evento `roles`).

253. **Prompt de auditoría completa** (pedido del usuario; solo documentación, sin versión nueva). `docs/prompt-auditoria-completa.md`: funcionamiento de
    cada pantalla, copias de ida y vuelta, modo equipo, rendimiento, código y procesos. Se apoya en `docs/prompt-auditoria.md` (nº 237) para la seguridad.
    Ejecutada en el nº 255.

254. **Planes de la app** (solo documentación): Personal, Obra, Equipo y Empresa, elegidos por el usuario, con descripción, límites y precios tentativos en
    `docs/planes.md`. **Sin aplicar en la app.**
    Después: memoria al doble (1, 20, 100 y 200 GB) y paquetes de espacio adicional, con un 40 % de ganancia mínima pedida por el usuario.

255. **Auditoría completa (v259)** (el usuario: «empieza la auditoría»; según `docs/prompt-auditoria-completa.md`). Informe para el usuario en
    `docs/PlanMark-auditoria-completa-2026-12.pdf` (fuente `.html`; `auditoria-pdf.mjs` admite ahora nombre y versión). 14 fallos corregidos en su origen:
    - **Modo equipo**: al subir de local a una cuenta, los archivos iban antes que el proyecto y se perdían (`order` en `sync.js`); lo restaurado tras un
      borrado volvía a desaparecer (`restore: true`; un proyecto eliminado solo lo recupera quien lo eliminó); un 503/429 al subir un archivo lo daba por
      enviado (`REFUSED`); con el reloj atrasado se perdían los cambios (`_rev` siempre mayor que el anterior); lo escrito mientras llegaban datos se pisaba
      (`applyRemoteIfIdle`); más de 25 MB de cambios no pasaban nunca (`BATCH_BYTES`); número de tarea repetido al reintentar; «Compartir proyecto» sin los
      archivos aún no descargados (`downloadMissing`).
    - **Todos los modos**: PDF protegido → hoja en blanco al descargar el plano (`src.isEncrypted` → imagen base); fotos sin espacio perdidas sin aviso
      (`savePhotos`); último texto de un parte al salir; fechas en UTC (`dayISO`/`todayISO`); CSV con fórmulas; `planScale.sheetId` al importar un .json.
    - De paso: verde de «conforme» con contraste suficiente (`--ok-text`), y `scripts/proyecto-prueba/build.mjs` vuelve a funcionar.
    - Comprobado sin fallos: permisos (5 papeles × 12 acciones), copias por todos los caminos (registro a registro y sha256), servidor puesto en marcha desde la
      copia diaria, axe-core en todas las pantallas, memoria tras 30 planos (38 → 48 MB), y 10 fallos metidos a propósito, los 10 detectados.
    - Límites: la copia automática completa en modo equipo no incluye archivos nunca descargados (están en el servidor); una recarga brusca antes de 0,6 s puede
      perder las últimas letras de un parte. Sin probar: teléfono real, correo real, `docker build` (no hay demonio en el contenedor).
    - Pruebas nuevas: `roles.test.js`, `teamsync`, `roundtrip`, `correctness` (23; 16 fallan con la v258).

256. **Abrir los planos al instante (v260)** (el usuario: «en Fieldwire los planos son más fluidos al abrir… quizá reduce la calidad al subir»). Fieldwire
    convierte cada plano en imagen al subirlo (mínimo 150 ppp, según su ayuda). Aquí la causa no era la calidad guardada sino el orden: al
    abrir, la pantalla se vaciaba y quedaba en blanco hasta descomprimir la imagen entera (16 Mpx, 64 MB en memoria).
    - **Vista ligera guardada** (`sheetpreview.js`): ~4 MB en memoria, WebP en `meta` (por dispositivo, fuera de copias y sincronización), dos por plano como
      mucho. Se preparan solas en segundo plano desde la lista de Planos (`warmPreviews`), también las de los planos ya subidos, y se borran con el archivo.
      Ancho = mitad, cuarta parte… de la imagen (la reducción que usa el navegador): al tamaño exacto de pantalla se veía más borrosa (contraste 19 frente a 25).
    - **Sin blanco**: `route()` espera la vista (150 ms como mucho) con la lista aún visible; empieza al tocar (`pointerdown`). Fuera el fundido del visor.
      Sin vista guardada, la miniatura hace de fondo mientras llega la imagen.
    - El PDF se empieza a leer 300 ms después de abrir. La imagen completa y el redibujado nítido al ampliar siguen igual.
    - Medido con un A0 de 60 000 líneas y la CPU frenada 4×: de 290-450 ms (con blanco) a 120-175 ms (sin ningún fotograma en blanco).
    - Pruebas: `openplan.test.mjs` (fotograma a fotograma, teléfono y PC).

257. **Nitidez al ampliar, ~20 veces más rápida (v261)** (el usuario: «tarda mucho para que el plano alcance su máxima resolución al acercar», y sin
    imágenes en blanco). Causa: en cada ampliación o movimiento pdf.js repasaba **todos** los trazos de la hoja aunque en pantalla hubiera un rincón,
    y cualquier movimiento lo cancelaba y empezaba de cero.
    - **Solo lo visible**: pdf.js 4.10.38 → **6.5.438**, que anota qué parte de la hoja ocupa cada trazo (`mapPage`, una vez, en segundo plano, al abrir el
      plano) y dibuja solo los de la zona (`regionFilter`). También en «Comparar» y en el OCR. El resultado es idéntico píxel a píxel (probado).
    - **Fuera del hilo principal**: `pdf.renderer.min.mjs` dibuja en un worker; los gestos no se frenan. Al subir un plano, no (memoria).
    - **Sin saltos**: margen alrededor de lo visible (mover un poco no redibuja nada), espera de 200 → 90 ms, y el nuevo aparece encima en 0,12 s sin quitar
      antes el anterior.
    - Cambios de pdf.js 6: se cierra con `doc.loadingTask.destroy()` (`doc.destroy()` ya no existe y el fallo quedaba tapado por un `catch`); `constructPath` lleva
      los tramos en otro sitio (`needsOcr`); JPEG 2000, JBIG2 y color en `vendor/pdfjs/wasm`; `vendor.mjs` admite barras escapadas ante un carácter de control.
    - Medido con un A0 de 26 000 grupos de trazos y la CPU frenada 4×: ampliar de 2,8-5,8 s a 0,25-0,3 s; mover poco, de 4 s a 0,01 s; ningún fotograma sin
      el dibujo nítido. Si se amplía nada más abrir un plano pesado hay que esperar a la primera lectura.
    - Pruebas: `sharpzoom.test.mjs` (teléfono, PC y comparación de zonas con la hoja entera).

258. **Pellizco sin tirones (v262)** (el usuario, con un plano real A1 de ventilación de 364 000 instrucciones: «sigue habiendo algo como lag breves al
    hacer zoom»). Con su plano, el dibujo nítido ya tardaba 0,15-0,2 s (3 s en la v260); los tirones venían de otra cosa: al cambiar de tamaño, la gráfica
    descomprimía otra vez la imagen completa (16 Mpx, 64 MB): 9 veces en tres pellizcos, con paradas de 120-215 ms en los primeros.
    - **La imagen completa ya no se pinta en los planos PDF** (`.stage.lite`): de fondo, un lienzo de media resolución guardado como las vistas ligeras (`VIEWS` = 3),
      y encima el dibujo nítido, que ahora entra a partir de esa resolución (`baseScale`). Imágenes sueltas y PDF ilegibles: como antes.
    - **Se afina durante el gesto**: si lo de debajo se queda corto (×1,5) se redibuja sin esperar a soltar, como mucho cada 0,2 s y sin cancelarse.
    - Recién abierto, con el PDF aún sin leer (~1-3 s): la imagen completa solo entra al soltar los dedos.
    - Cómo se midió: las e2e van a densidad 1 y sin gráfica y no lo mostraban. Con `channel: 'chromium'`, densidad 2,8125 y `--use-angle=vulkan --use-vulkan=swiftshader
      --enable-features=Vulkan --ignore-gpu-blocklist --enable-gpu-rasterization`, mirando en la traza los huecos entre `DrawFrame` y `GpuImageDecodeTaskImpl`.
      Resultado: ninguna parada durante el pellizco (antes 7-17) y de 3-6 a 10 actualizaciones de nitidez. Ampliando nada más abrir quedan algunas, menos que antes.
    - Pruebas: dos más en `sharpzoom.test.mjs`.

259. **Abrir un plano justo al cerrarse un menú o una ventana (v263)**. La CI falló en la v261 y la v262 en dos pruebas distintas con lo mismo: el plano no
    aparecía. Fallo de la app, anterior a esas versiones: al cerrar una capa se pide `history.back()`, que llega con retraso; si entretanto se cambia de
    pantalla, el navegador deshace el cambio y se vuelve a la de antes (más probable con el aparato ocupado). `backing` en `ui.js` lo detecta por el
    `hashchange` y vuelve a abrir la dirección perdida (`history.forward()` no vale: según el momento cae en otra entrada).
    - Prueba en `app.test.mjs` (teléfono y PC, falla sin el arreglo).
    - **v264**: las ventanas «Categorías» y la ficha de un equipo ponían el cursor en el primer campo y lo quitaban a los 60 ms en el teléfono; `modal({ quiet: true })`
      directamente no lo pone (el teclado podía asomar, y en la CI se perdía un Intro).

260. **La app se adapta a la potencia del dispositivo (v265)**. El usuario pasó a un Motorola G17 (gama de entrada: Helio G81, Mali-G52) y lo notaba menos fluido que
    su Samsung. Medido con el procesador frenado 6 veces, pantalla de densidad 2,75, 60 planos y 300 tareas:
    - **Trabajo de fondo mientras se desplaza**: en un teléfono nuevo están por preparar las vistas y el texto de todos los planos, y se hacía a la vez que se movía la
      lista. Ahora esperan a que nadie toque la pantalla (`whenCalm`): 63 pausas → 25 en 21 s (casi lo mismo que sin nada pendiente).
    - **Ampliar un plano con 60 tareas**: cada dedo escribía la posición y volvía a medir la pantalla, dos veces por fotograma, y el tamaño de los pines recalculaba también
      las anotaciones. Una vez por fotograma (`applySoon`), medir antes de escribir, pines cada 3-20 % de cambio (exactos al parar), y la miniatura de debajo se suelta.
      Pausas 7,0 → 3,5 s; código 4,2 → 0,9 s; estilos 2,7 → 0,7 s.
    - **Niveles** (`js/core/perf.js`): mide los fotogramas de los primeros gestos y de uno de cada seis; dos malos bajan un nivel, 20 buenos suben. Ligero: el afinado a mitad
      del pellizco va al 60 %, menos margen y sin animaciones de entrada. Mínimo: se afina al soltar. Lectores de OCR: 4/2/1. Quieto, la calidad es la misma.
    - Probado y descartado: `content-visibility` en las listas (abren antes, pero las pausas al desplazar pasaban de 2,5 a 7,9 s) y `decoding="async"` en las miniaturas.
      `Input.synthesizeScrollGesture` no movía la página: comprobar que llegan avisos de `scroll` antes de creer una medida.
    - Pruebas: 2 en `sharpzoom.test.mjs`; `newPhone` fija el nivel 0 (`perf: null` para que lo mida la app).

261. **Ampliar sin volver a dibujar anotaciones y pines en cada fotograma (v266)**. Con la v265 el usuario seguía notando tirones al ampliar en el Motorola G17. Las
    medidas del nº 260 frenaban el procesador, pero lo que faltaba era la gráfica: al cambiar la escala, el navegador volvía a dibujar desde cero anotaciones, pines y
    la sombra de la hoja (con desenfoque) en cada fotograma. En los niveles 1 y 2:
    - Durante el gesto (`.stage.zooming`, la pone `freeze()` de `viewport.js`) cada pin y la capa de anotaciones son capas ya dibujadas que solo se estiran; 140 ms después
      de parar se quita y quedan nítidas. La capa de anotaciones se coloca al tamaño que tiene en pantalla (`layOut`), y otra vez cada vez que el zoom se duplica: con
      solo `will-change`, Chrome la dibujaba al tamaño de la hoja entera y costaba el doble.
    - Sin sombra alrededor de la hoja. Y, en todos los niveles, los lienzos del plano sin transparencia (`alpha: false`): la gráfica no pinta lo que tapan.
    - Medido en 4 s de pellizcos (procesador frenado 3 veces, nivel 2, plano real, 60 pines y 60 anotaciones): 72 → 192 fotogramas, paradas 3,9 → 0,8 s, trabajo del
      proceso de la gráfica por fotograma 139 → 29 ms; solo con 60 pines, 43 → 19. Es una gráfica simulada por programa: sirve para comparar, no son tiempos del teléfono.
    - Al medir: el grosor de una anotación (`width`) es una fracción del ancho del plano; con un 4 cada trazo era cuatro veces la hoja y las medidas no valían.
    - Prueba: ampliada la de dispositivos poco potentes de `sharpzoom.test.mjs`.

262. **Ampliar con cuadros de la imagen y dibujar el PDF solo en reposo (v268)**. Con la v266 el usuario seguía notando tirones en el Motorola G17; probó los mismos planos en
    Fieldwire y allí van bien, con algo menos de resolución (parece usar imágenes ya hechas). Faltaba medir pellizcos seguidos con pausas cortas: el dibujo del PDF
    empezaba 90 ms después de soltar y seguía durante el gesto siguiente. Las medidas de antes no lo veían: `setCPUThrottlingRate` solo frena la página, no sus workers
    (ahora, además, `taskset -c 0,1` para todo el navegador, y se cuentan los huecos solo mientras se mueven los dedos).
    - **El PDF se dibuja solo sin dedos en la pantalla** (0,12-0,35 s después, según el nivel) y se corta al volver a tocar. Leerlo y anotar sus trazos, al abrir, también espera.
      Se quita el afinado a mitad del gesto (nº 258 y 260).
    - **Cuadros de la imagen completa** (`tiles.js`, 768 px): un worker la descomprime una vez y entrega los que se ven, de uno en uno. Entran cuando el fondo se estira más
      de 1,5 veces (o antes, si el PDF no se puede dibujar) y se ocultan al alejar: vistos muy pequeños costaban más de lo que aportaban. Al salir del plano se suelta todo.
    - **En todos los dispositivos** (no solo en los niveles 1 y 2): anotaciones y pines congelados al ampliar, y en táctil sin sombra. Las anotaciones quedan siempre al tamaño de
      pantalla (`layOut`): solo se dibujan una vez al parar.
    - Medido (plano real, 8 gestos con pausas de 0,35 s, 2 núcleos, procesador frenado 4 veces): 47 y 45 tirones con la v265 → 20 y 14; con 60 pines y 60 anotaciones, de 10 a
      37 imágenes por segundo. Gráfica simulada por programa: vale para comparar, no son tiempos del teléfono.
    - Pruebas: adaptadas las de `sharpzoom.test.mjs` (cuadros que cubren la pantalla con los dedos encima, sin dibujar el PDF hasta soltar).

263. **Alejar solo un poco, plano centrado y sin montarse con el vecino (v269)**. Captura del usuario: el plano reducido a la mitad, descolocado, y el siguiente encima al deslizar.
    El mínimo de zoom era fijo (0,05), sin relación con la pantalla, y nada sujetaba la posición. En `viewport.js`:
    - Al alejar, como mucho el 85 % del plano ajustado a la pantalla (`MIN_ZOOM`): dedos, rueda y botones.
    - `hold()` en `apply()` (por ahí pasa todo movimiento): en el eje en el que el plano cabe, queda centrado y fijo; en el que no, se mueve sin poder perderlo de vista y
      cualquier punto se puede llevar al centro. Así, al deslizar, el plano está siempre en su hueco y el vecino no se le monta encima.
    - Al girar el teléfono (o cambiar el tamaño de la ventana) con el plano entero a la vista, se ajusta al nuevo tamaño; antes conservaba el de la otra orientación.
    - Borde fino en la hoja en táctil: sin la sombra (nº 262) no se distinguía del fondo en el tema claro. Se quita mientras se amplía, y nunca con `outline`: se pinta por
      encima de todo y añade una capa del tamaño de la hoja (de ~30 a 52 tirones en la medida del nº 262).
    - Pruebas: dos en `swipe.test.mjs` (teléfono y PC).

264. **El plano ya no empieza en negro (v270)**. El usuario, con la v269 en su Samsung: «la pantalla del plano inicia negra y luego van cargando las cosas». Reproducido en el contenedor
    grabando la pantalla fotograma a fotograma; dos fallos y una precaución:
    - **Pantalla vacía al abrir**: `route()` espera al plano 150 ms como mucho; si leer la imagen tardaba más, el visor se quedaba esperándola sin pintar nada (negro en el tema
      oscuro; ~0,6 s con lecturas de 0,6 s). Ahora `renderViewer` no espera: la hoja blanca y la miniatura salen ya, y la imagen entra al estar leída (`knownUrl` en `db.js`).
    - **Memoria gráfica vaciada**: si Android la vacía, los lienzos se quedan sin nada y el plano salía en blanco para siempre. Un lienzo testigo (`watchGpu`, `sheetpreview.js`)
      emite `obraplan:gpu` y se rehacen fondo, cuadros, vecinos y dibujo del PDF (~0,3 s; probado con `Browser.crashGpuProcess`).
    - **Menos memoria**: la v268 leía la imagen completa (64 MB) al abrir cada plano; ahora solo al ampliar, y se suelta a los 20 s sin ampliar (`IDLE_MS`, `tiles.js`).
    - **Precaución**: fuera `alpha: false` de los lienzos (nº 261): sin contenido, un lienzo opaco puede verse negro. No se pudo reproducir aquí. Misma fluidez al ampliar
      (48-52 fotogramas por segundo frente a 48-54, dentro del ruido), con ~13 % más de trabajo de la gráfica.
    - Pruebas: tres en `openplan.test.mjs` (fallan con la v269).

265. **Los equipos y los metrados llegan con el plano al deslizar (v271)**. El usuario notaba que, al pasar de plano, los nombres de sus equipos tardaban en aparecer. El plano vecino que
    asoma (nº 243) llevaba tareas, fotos, enlaces y anotaciones, pero no las etiquetas de Equipos/Tableros ni los recorridos de Metrados: se leían del almacenamiento después de llegar.
    - `equipOverlay` (`equiplayer.js`) y `runsOverlay` (`viewerruns.js`) los añaden a la copia del vecino, respetando los interruptores de 👁 (también en los vecinos ya preparados).
    - Esa copia no se quita hasta que las capas propias están pintadas (`ready`), para que no desaparezcan un momento.
    - La última lista de equipos queda en memoria (`knownItems`): al pasar varios planos seguidos, sin vecino preparado, las etiquetas salen con el plano y se releen después.
    - En el visor, buscar etiquetas siempre dentro de `#equip-links` (hay otras en los vecinos).
    - Pruebas: dos en `swipe.test.mjs` (teléfono y PC, con lecturas de 0,5 s), que fallan con la v270.

266. **Auditoría general (v272)**. Pedida por el usuario; con `docs/prompt-auditoria-completa.md`, centrada en lo cambiado de la v259 a la v271. Informe: `docs/PlanMark-auditoria-general-2026-12.pdf`
    (`node scripts/auditoria-pdf.mjs auditoria-general-2026-12 v272`). Seis fallos, todos corregidos:
    - **Crítica, equipo**: el servidor entregaba los `.mjs` como `application/octet-stream` y, con `nosniff`, el navegador los rechaza: con servidor no se podía subir ningún PDF. La auditoría
      nº 255 no lo vio porque el servidor estático de las e2e sí ponía el tipo. Pruebas: tipo de cada extensión servida (`security.test.js`) y subir un PDF con el servidor (`teamsync`).
    - **Alta, actualización a medias**: el service worker pedía cada archivo a la red y lo guardaba encima de la caché: un corte a mitad mezclaba dos versiones y la app no arrancaba
      («does not provide an export named…»), tampoco sin conexión, hasta volver la red. Ahora los archivos de `SHELL` salen siempre de la caché de su versión (completa, `addAll`), y la nueva entra al
      instalarse entera, con la recarga de siempre. De paso, arranque con 250 ms de retraso por archivo: de 5,1 a 0,34 s. Un teléfono con la v271 cortado al pasar a esta se recupera solo al volver la red.
    - **Alta, memoria**: la caché de vistas (`sheetpreview.js`, por sus lienzos) y la de PDF abiertos (`hires.js`, `holders` que solo se limpiaban con más de 3 PDF) retenían el visor entero de cada
      plano visitado: ~830 elementos y 146 escuchas por plano (ya pasaba en la v259). `onGone(ancla, fn)` en `ui.js` suelta los lienzos y `prune` limpia todos. 40 planos: de 33 300 elementos a 200 en el inicio.
    - **Media**: un trazo a medias se perdía al recargarse la app, acabar el OCR de ese plano o cambiar el rol → `drawingNow()`. El visor 3D abierto también retrasa la recarga.
    - **Media, equipo**: plano sin descargar y sin conexión = hoja en blanco sin explicación → aviso, y aparece al volver la red.
    - **Baja**: contraste de «Restablecer la app» elegido, en PC oscuro (4,14 → más de 4,5; comprobado con axe-core).
    - **Proceso**: `npm run check` avisa de nombres de otro módulo usados sin importar (un fallo así se coló durante esta misma auditoría). Prueba nueva de la escala general en planos que son imágenes.
    - Comprobado sin fallos: datos de la v259 idénticos al abrirlos ahora, 26 pantallas con axe-core, memoria de las demás pantallas y del 3D, 200 planos y 500 tareas (≤ 131 ms por lista), carga con 200 usuarios
      (sync p95 102 ms), `npm audit` sin avisos, 10 fallos a propósito (9 detectados; el décimo, con la prueba nueva).
    - Para buscar fugas: instantánea del montón por CDP y camino desde la raíz hasta un `<div class="viewer">`; contar `Nodes` tras `collectGarbage`, no solo las escuchas.

267. **Refuerzo de seguridad gratuito (v273)**. El usuario preguntó por hardening, SOC 2, ISO 27001 e ISO 27701 y pidió aplicar lo que fuera gratis. Controles y lo que falta, en `docs/seguridad/README.md`.
    - **Dos fallos reales en la app** (existían desde hace tiempo): el botón «volver» del visor copiaba el `?back=` de la dirección sin `esc()`, y `sheet.version` de un proyecto recibido no pasaba por
      `cleanCodes`. Con un enlace o un proyecto preparado se podía meter contenido falso en la pantalla; la CSP impedía ejecutar código. El primero lo encontró CodeQL; el segundo, al buscar
      parecidos. Repasados con código escondido todos los campos numéricos: ninguno más. `#/p/<id>/__proto__` ya no da error.
    - **Verificación en dos pasos** (`server/twofactor.js`, TOTP RFC 6238, sin librerías): Mi cuenta › Activar (QR, clave o abrir la aplicación). El secreto va cifrado (AES-256-GCM) con `DATA_DIR/clave.key`,
      fuera de la base de datos. Cada código vale una vez; sirve también uno de recuperación. Se pide además al cambiar la contraseña con un código. Bloqueo propio (`2fa:<id>`), que no se borra al acertar la
      contraseña, y aviso a la persona al tercer fallo. `npm run admin -- quitar-dos-pasos`. La API responde `need: 'code'`.
    - **Cuentas**: contraseñas fáciles rechazadas (`server/passwords.js`, sin consultar nada fuera), sesión de 180 días como máximo, avisos por correo (dispositivo nuevo, contraseña, correo, dos pasos).
    - **Registro de seguridad** (tabla `audit`, 1 año, sin contraseñas ni correos completos; `npm run admin -- actividad`) y **Descargar mis datos** (`/me/export`). Se borra con la cuenta.
    - **Servidor**: `PROJECT_QUOTA_GB` y `MIN_FREE_GB` (507: la app guarda el archivo, sigue sincronizando lo demás y lo reintenta a la media hora), sin HTTPS la API se niega y la página se redirige,
      `secure_delete`, carpeta de datos solo para su cuenta (700/600), copia diaria revisada al hacerla, cabeceras COOP y CORP, y avisos «· Seguridad:» al arrancar (`server/hardening.js`).
      `npm run start:seguro` y la imagen de Docker usan `--permission` de Node.
    - **`despliegue/`**: Docker Compose y Caddy (HTTPS gratis y automático). Probados aquí la imagen y el `Caddyfile` con las mismas restricciones (solo lectura, sin permisos, sin root): es la primera vez que se
      prueba el `Dockerfile`. El Compose completo solo se validó (`config`): aquí Docker no tiene red propia. El certificado real, sin probar hasta tener dominio.
    - **GitHub**: flujo «Seguridad» (CodeQL + `npm audit` + firmas, en cada subida y los lunes) y acciones fijadas por su huella. CodeQL deja 12 avisos revisados que son falsas alarmas (alfabeto de 32 caracteres sin
      sesgo, workers, `blob:`, textos que ya pasan por `esc()`). `SECURITY.md`. Historial de git sin claves.
    - Pruebas: `server/test/hardening.test.js` (13), `twostep.test.mjs` (2), y casos nuevos en `teamsync` y `security` (fallan con la v272).
    - No hecho, por consultar al usuario: copias cifradas con contraseña y bloqueo de la app con PIN (añaden pantallas).

268. **Máxima resolución mucho antes (v274)**. Captura del usuario con el zoom al máximo y todo borroso: «está demorando demasiado en cargar su máxima resolución».
    - **Causa** (medida con su plano, 221 000 trazos): dibujar la zona visible cuesta solo 0,02-0,06 s. Lo lento era prepararse en **cada** apertura (leer todas las instrucciones y anotar qué trazos hay en cada parte, nº 257),
      y además no empezaba hasta que se soltaba la pantalla un rato (`whenCalm`), porque ese trabajo pasaba por la página y quitaba fotogramas.
    - **Hilo propio** (`plans/sharpworker.js`): pdf.js entero (lectura y dibujo) corre en un worker con su `CanvasFactory` y su `FilterFactory`; la página solo recibe la imagen terminada. Por eso ya se
      lee desde que se abre el plano, aunque se esté ampliando. Sigue sin **dibujarse** con los dedos encima (nº 262). Al salir del plano se corta la lectura: al pasar varios seguidos no hacen cola.
      Si el hilo falla, se dibuja desde la página como antes (`pagePainter`).
    - **Mapa guardado** (`map:v1:<pdf>:<página>` en `meta`, ~58 KB comprimido): se hace de paso al subir el plano (`recordOperations` en `fileToSheets`) o la primera vez que se abre uno antiguo. Lleva la versión
      de pdf.js y su tamaño; si no cuadra o está dañado se rehace. Se borra con el archivo; no va en las copias ni se sincroniza.
    - Espera tras soltar los dedos: de 120/250/350 a 60/120/200 ms según la potencia.
    - **Medido** con la CPU limitada a menos de un núcleo, desde que se sueltan los dedos hasta verse nítido: recién subido, de 3149 a 377 ms; al volver a abrir la app, de 1458 a 149 ms; ampliaciones siguientes, de 167 a 62 ms.
      Pellizcando nada más abrir (página ×4 más lenta): de 2-3 fotogramas perdidos (el peor, 150 ms) a ninguno. Subir un plano tarda ~0,4 s más. Mismo dibujo, píxel a píxel, que la v273 (su plano y un PDF con
      transparencias, degradados, máscaras, tramas e imágenes).
    - **Costura**: en la captura una parte del dibujo no encajaba con la de al lado. No se puede reproducir sin la gráfica del teléfono; lo más probable es que un cuadro de 768 px estirado a más de 15 000 px pierda
      precisión. Al ampliar mucho, los cuadros son de 192 o 48 px (`SIZES` en `tiles.js`) y ninguno pasa de 4000 px de pantalla.
    - ⚙ › Diagnóstico: línea «Nitidez del último plano» (cuánto tardó en estar listo, de dónde salió el mapa y ms del último dibujo).
    - Pruebas: 5 nuevas en `sharpzoom.test.mjs` y el zoom máximo en la de los cuadros. La del nº 265 fallaba con el ordenador cargado (también en la v273) por su límite de 400 ms: margen más amplio, misma exigencia.
      Dos veces, en más de 200 repeticiones, contó un hueco de 1-2 fotogramas en las etiquetas al cambiar de plano en PC; no se pudo repetir ni en 112 cambios seguidos. Si vuelve, mirar ahí.

269. **Servidor listo para publicarse y app de Play Store (v275)**. El usuario quiere probar la app con otras personas, alquilar un servidor y llegar a Play Store. Pasos y costos para él en `docs/publicar.md`.
    - **`despliegue/instalar.sh`**: una orden en un Ubuntu 24.04 vacío. Instala Docker (paquetes de Ubuntu, se parchean solos), cortafuegos y fail2ban; pregunta dirección, responsable, quién puede registrarse y correo; escribe
      `.env` (solo legible por root), comprueba que el dominio apunta al servidor **antes** de pedir el certificado, enciende y manda un correo de prueba. Se puede repetir. `actualizar.sh` vuelve solo a la versión anterior si la nueva no arranca.
    - **Correo**: DigitalOcean cierra los puertos 25, 465 y 587; el instalador usa el 2525 de Brevo (`smtp://…:2525`, con STARTTLS). `npm run admin -- probar-correo <email>`.
    - **Registro cerrado** (`CUENTAS`): mientras se prueba, solo se registran los correos de la lista y las personas invitadas. «-» o vacío = cualquiera.
    - **Páginas públicas** (`server/legal.js`): `/privacidad`, `/terminos` y `/eliminar-cuenta` (la exige Google Play), con el responsable y el contacto en variables, no en el repositorio. Enlazadas al crear la cuenta y en
      Mi cuenta. Son un borrador: debe revisarlas un abogado.
    - **App de Play Store** (`android/play`, `npm run android:play`): Trusted Web Activity con `androidbrowserhelper` 2.8.0, API 36, avisos con el icono de PlanMark, recibir archivos compartidos y enlaces de invitación.
      `/.well-known/assetlinks.json` sale de `ANDROID_PAQUETE` y `ANDROID_HUELLA`. La clave de subida, siempre fuera del repositorio (el guion se niega si está dentro).
    - **Probado**: instalador (con apt, ufw y systemd simulados), Compose completo de verdad con HTTPS de Caddy (certificado local), actualización buena y rota, y dos teléfonos simulados contra ese servidor (registro, invitación y
      tarea compartida). El `.aab` compila y se revisó su contenido. **Sin probar**: una máquina real, el certificado de Let's Encrypt, un envío real con Brevo y la app en un teléfono.
    - Pruebas: 2 nuevas en `hardening.test.js`.

270. **Menú del proyecto por grupos (v276)**. El usuario mandó una captura del menú de Fieldwire y pidió organizar el nuestro de forma parecida; vio dos propuestas (A clara, B azul marino) y pidió aplicarlo sin decir cuál: se aplicó
    la recomendada, la **B**.
    - Grupos que se pliegan y se recuerdan en el dispositivo (`obraplan.navClosed`): Trabajo en obra, Instalaciones, Gestión del proyecto y Tareas. Plegado, la sección en la que se está sigue a la vista.
    - Tocar el nombre del proyecto abre la lista para pasar a otro, en la misma sección. La Papelera pasa a Gestión del proyecto y las vencidas llevan su número en rojo.
    - **«Equipo» se llama ahora «Personas»** (se confundía con «Equipos»); la dirección sigue siendo `#/p/:id/team`. Iconos repetidos cambiados: Tableros, Por verificar y Todas las tareas.
    - Azul marino en los dos temas (`--side*`), filas de 34 px en PC y 44 px en teléfono. Las reglas antiguas del menú se quitaron de `styles.css`.
    - Pruebas: `projectnav.test.mjs`, en teléfono y PC.

271. **Aspecto nuevo del inicio y del Panel (v277)**. El usuario pidió seis requisitos (jerarquía visual, cuadrícula de 8 puntos, escala tipográfica, imagen a pantalla completa, vidrio en capas y luz ambiental), vio la propuesta con
    imágenes y dijo «Me gusta, aplica quiero probarla». Se hace por partes: primero el inicio y el Panel. **Cambia lo decidido en los nº 225-228** (sin transparencias), solo en esas dos pantallas por ahora.
    - Todo en `css/scene.css` (las seis reglas, arriba del archivo). `.lux` redefine los colores de siempre como vidrio, así que las tarjetas existentes valen sin tocarlas. Las reglas viejas del inicio y del Panel salieron de `styles.css`.
    - **Portada** (`js/project/cover.js`): la foto elegida (`project.coverId`, archivo «Portada.jpg» de 2400 px como mucho, sincronizado y en las copias) o, si no hay, el plano del proyecto dibujado en azul con la vista ligera del nº 256.
      Se elige en Ajustes del proyecto o en el ⋮ del inicio. El proyecto de ejemplo lleva la Torre Mirador al atardecer, dibujada con su propio modelo (`icons/portada-v.webp` y `-h.webp`).
    - **Inicio**: el último proyecto abierto en el dispositivo (`js/core/recent.js`, `obraplan.recent`) a pantalla completa, con «Continuar en <último plano>»; los demás, en una lista. Los proyectos se abren ahora por el **Panel**
      (antes, por Planos). «Nuevo proyecto», «Importar» y «Tutoriales», al final; sin botón «+» flotante ni saludo.
    - **Panel**: portada, avance y tres cifras, «Lo urgente» (vencido o que vence en 7 días) y «Últimos planos». Lo demás sigue debajo; los planos con tareas abiertas están en el detalle de «Por hacer».
    - **Barra de abajo** en el teléfono (Panel, Planos, Tareas, Más) en todas las secciones menos el visor. En PC, el menú va separado del borde. La sección actual del menú, en amarillo.
    - **Fluidez**: desenfoque solo sobre la foto y ninguno con la app en nivel Ligero o Mínimo (nº 260). El visor de planos no cambia.
    - Fallos vistos al probar: los botones fijos tapaban el texto al bajar (ahora suben con la foto), el vidrio claro se veía gris en PC (más opaco) y la animación de entrada apagaba el desenfoque (sin animación en `.lux`).
    - Pruebas: `cover.test.mjs` (7), en teléfono y PC; la del aspecto sigue exigiendo superficies lisas en el resto de pantallas. **Sin medir** en un teléfono real.
    - En GitHub falló una prueba de sincronización ajena a esto: pasaba su margen de 40 s como dato de `until` (4.º argumento, `{ timeout }`) y esperaba solo 10 s. Corregida, con 90 s.

272. **Vuelta al aspecto anterior (v278)**. El usuario probó el aspecto del nº 271 y dijo «No me gustó mucho, vuelve a lo anterior»: el inicio, el Panel, el menú y los colores quedan como en la v276. No volver a proponer foto de
    portada ni la barra de abajo. Poco después aclaró que la escala tipográfica y el vidrio en capas sí le gustaban, y pidió ver cómo quedarían.
    - Código de la v276 restaurado y quitados `css/scene.css`, `cover.js`, `recent.js`, las dos imágenes y `cover.test.mjs` (siguen en el commit `155a802`). Se conserva el arreglo del margen en `teamsync.test.mjs`.
    - En sus datos pueden quedar `project.coverId`, el archivo «Portada.jpg» y `obraplan.recent`: se ignoran.

273. **Escala tipográfica y vidrio en capas en toda la app (v279)**. Del rediseño del nº 271 le gustaron esas dos cosas. Vio una muestra sobre el diseño de siempre (sin foto, sin barra de abajo, todo en su sitio) y dijo «Me gusta, aplícalo a toda la app».
    - **Cinco tamaños de texto** (28, 20, 16, 14 y 12: `--fs-display/title/body/small/label`) en lugar de 41. `npm run check` rechaza cualquier otro. Los textos dibujados sobre el plano no cambian.
    - **Vidrio** en `css/glass.css`: fondo azul muy suave, tarjetas translúcidas sin desenfoque, barra superior y menú del teléfono azul marino con desenfoque, y ventanas, menú ⚙ y ficha de tarea con más desenfoque y sombra.
    - Donde frenaría, no hay: sobre el plano y el modelo 3D las barras van casi opacas y sin desenfoque, y con la app en nivel Ligero o Mínimo (nº 260) se quita en todas partes.
    - **Detalles que no se ven a simple vista**: el vidrio de la barra va en un `::before` (con `backdrop-filter` en la barra, los menús que lleva dentro no desenfocan ni se salen de ella) y el oscurecido de las ventanas
      aparece con color, no con opacidad (la opacidad apaga el desenfoque mientras dura y se veía un salto).
    - En oscuro, el rojo de lo vencido (`--danger-text`) se aclaró: sobre el vidrio quedaba en 3,5:1.
    - Tutoriales grabados de nuevo. Pruebas: la del aspecto comprueba el contraste sobre el vidrio en el peor caso, que no haya desenfoque sobre el plano ni en los niveles 1 y 2, y la del nº 185 que las ventanas se distingan. **Sin medir** en
      un teléfono real: el desenfoque lo hace la gráfica y aquí no la hay.

274. **Editor de fotos con barra a la derecha y medida escrita a mano (v280)**. Pidió, con una captura de Fieldwire, que las opciones de una foto fueran parecidas y una medida con flecha de doble punta en la que él escribe el valor.
    - **`js/media/photoeditor.js`** (antes dentro de `photoannotate.js`, que queda para ver, ampliar y sacar las fotos). Arriba: volver, fecha de la foto y compartir. A la derecha, sobre la foto y plegable: lápiz/rotulador, flecha/línea/formas, medida,
      texto, color y grosor, mover, papelera, deshacer y rehacer. Sustituye al panel de tres filas que quitaba sitio a la foto. En horizontal, la barra va abajo.
    - **Medida** (markup `type: 'dim'`, `text` con el valor y su unidad): se arrastra de un punto a otro y se abre «¿Cuánto mide?» (m, cm, mm o pulgadas; recuerda la última unidad). El texto sigue a la flecha y se pone al otro lado si no cabe. No se calcula
      nada. Vacío o cancelado, queda la flecha sola. Se cambia tocándola con la herramienta puesta o con «Cambiar medida» al elegirla. Sale también en la descarga y en el informe fotográfico, porque la dibuja la misma capa.
    - **Mover** arrastra una anotación sin pulsación larga (o la foto, si está ampliada). **Papelera**: borra lo elegido o, sin nada elegido, lo que se toque; nunca se abre con ella puesta. Color y grosor se aplican a lo elegido.
    - **Compartir** envía la foto con lo dibujado (Web Share con JPEG); si el navegador no comparte, la descarga.
    - Las fotos guardan su herramienta aparte (`obraplan.photoMarkup`): si no, la «Medida» de las fotos quedaría puesta en los planos, que no la tienen.
    - Pruebas: `photoeditor.test.mjs` (3).

275. **Barra de la foto plegada = solo mirar (v281)**. Al plegar las herramientas seguía puesta la última (la medida) y el dedo dibujaba. Ahora, plegada, no hay herramienta: se suelta lo seleccionado, se quita la ayuda, un dedo mueve la foto,
    dos la amplían (y al levantar uno, el otro la sigue moviendo) y el doble toque amplía o la muestra entera. Al desplegarla vuelve la herramienta que había, nunca la papelera. La flecha del botón apunta hacia arriba cuando está plegada. Prueba en
    `photoeditor.test.mjs` (teléfono y PC).

276. **Descripción libre en la medida de una foto (v282)**. El usuario no quería «¿Cuánto mide?» con unidades, sino como Fieldwire: «Agregar descripción», un campo libre y Cancelar/Confirmar (`askDim`; `DIM_UNITS` quitado; las medidas ya puestas se conservan).
    La ventana se abre y enfoca el campo dentro del gesto, sin esperar a guardar la flecha (en su captura el teclado no había salido; en Chromium sin interfaz no se puede comprobar), y va arriba en pantallas táctiles. Los textos largos se reparten en renglones
    y no se salen de la foto (`dimLabel`, `wrapWords`). Prueba en `photoeditor.test.mjs`.

277. **Cambiar la distancia de un recorrido de metrado (v283)**. Un recorrido guardado no se podía corregir: había que borrarlo y trazarlo otra vez. Al tocarlo, «Editar distancia» (modo `runedit`): se arrastran sus puntos, con los metros en directo
    y lupa, o se toca el botón de los metros y se escribe la distancia (se mueve el extremo relleno, el último tocado, en la dirección de su tramo; si se saldría del plano, avisa). Lo pintado se queda en su sitio: al alargar por un extremo lo
    nuevo queda pendiente y al acortar se recorta; en un punto intermedio se conserva la proporción (`remapDone`). Con deshacer. Prueba en `metrados.test.mjs` (teléfono y PC).

278. **Ficha de un recorrido de metrado más sencilla y avance del color de la línea (v284)**. Tenía seis bloques grandes iguales y no cabía en la pantalla. Ahora: el % en grande con «X m de Y m», un botón principal «Pintar avance», «Marcar todo» y «Quitar avance»
    (solo los que sirven: completa no ofrece pintar; sin avance no ofrece quitar) y una lista corta con Distancia, Partida y Eliminar. Cabe entera, sin desplazarse. El avance se pinta del color de su partida (trazo ancho y translúcido sobre la línea fina),
    también en las barras de la pantalla Metrados. Tutorial `metrar` grabado de nuevo. Prueba en `metrados.test.mjs` (teléfono y PC).

279. **Fotos de todo el proyecto (v285)**. Sección nueva «Fotos» en el menú del proyecto (`#/p/:id/photos`, `views/photos.js` y `project/projectphotos.js`) y «Ver sus fotos» en el ⋮ de cada carpeta de Planos (`?f=`). Junta las fotos y los vídeos de
    puntos del plano, tareas, equipos, tableros, partes e imágenes adjuntas, por carpeta y plano (lo que no está en un plano, al final). Las copias que lleva una tarea creada desde un punto de fotos no se repiten, salvo que se anoten aparte.
    Al abrir una: carpeta, plano, origen, fecha y autor, «Ver en el plano» (`?photo=<punto>` centra y resalta el punto; la ← vuelve a la foto con `?see=`) o abrir su ficha. Descarga: todas, una carpeta, un plano o las elegidas («Seleccionar» o
    mantener pulsada una). Una sola baja como foto; varias, en un .zip «Carpeta/Subcarpeta/Plano/fecha título_01.jpg», y las anotadas también con sus dibujos («_anotada.jpg»). Límite de 3,8 GB por .zip. Las miniaturas se cargan al acercarse a la
    pantalla. La descarga de fotos de todos los visores está ahora en `media/photodownload.js`. Pruebas: `photos.test.mjs` (teléfono y PC) y la pantalla en `overflow.test.mjs`.

280. **Descargar cada foto desde su miniatura (v286)**. En la pantalla Fotos, cada miniatura lleva arriba a la derecha un icono de descarga (26 px a la vista, 44 px al tocar) que baja esa foto o vídeo sin abrirlo. Si tiene anotaciones se elige
    «Con anotaciones» u «Original», igual que en el visor (`chooseVersion` de `media/photodownload.js`). Al seleccionar varias se oculta y deja su sitio a la marca. Prueba en `photos.test.mjs` (teléfono y PC).

281. **Auditoría de los cambios hechos con Antigravity y aplicados aquí (v287)**. El usuario siguió la v285 en otro repositorio (`CrisFerVas/PLANMARK-Antigravity`, v286-v295 de allí, 34 archivos). Se
    revisó el diff entero contra `4eb1e33` y se trajo lo bueno, corregido:
    - **Tal cual**: logos de empresa y cliente en el informe (PDF, Word) y al imprimir partes (`project.logoCompanyId/logoClientId`), plegar carpetas y planos en Fotos, permiso del dominio de Claude más
      estricto en la CSP, dos pasos y confirmación del correo al conectar la copia en la nube, guardado por bloques y Atrás en la app de Android, tope de 16 Mpx al unir foto y anotaciones, y botones que se quedaban
      desactivados (`e.currentTarget` es null después de un `await`).
    - **Subida por bloques** (`GET/PATCH /files/:id/part`, > 2 MB, bloques de 4 MB): sigue donde se cortó. Corregido: tras tres desfases el archivo se daba por rechazado y salía de la bandeja (los demás no lo
      recibían nunca); si estaban todos los bytes pero sin cerrar, contaba como subido; dos bloques a la vez se mezclaban; lo que quedaba a medias se limpiaba con lecturas síncronas.
    - **Solo con Wi-Fi** (⚙ › Fotos, solo con servidor): los archivos que esperan van al final del envío; antes 150 pendientes frenaban las tareas. Solo Chrome de Android dice qué red usa.
    - **Metrados de dos personas** (`mergeRun`): se juntan los tramos pintados a la vez. Corregido: un tramo quitado por uno mismo volvía si se había cortado la respuesta.
    - **Antes / Después** (`photoStages`, `media/photostage.js`, al editar la tarea o en la ficha del equipo; dos columnas en el informe). Corregido: el valor se pintaba sin filtrar; Word llevaba etiquetas en un
      orden que el formato no admite. **Instalar app** (inicio y ⚙): no se ofrece dentro de la app de Android ni de la vista previa, y suelta sus escuchas. **Escala y medir** en la barra del plano: el nombre del
      plano tapaba la última opción. Fotos: lo plegado no se recordaba (el `id` de los grupos lleva un carácter nulo que se pierde en la página). `instalar.sh`: dominios `.com.pe` como raíz.
    - **No aplicado**: su icono de descarga en las miniaturas (se queda el del nº 280) y el tope de la capa de anotaciones al ampliar (`viewport.js`), que además relajaba una prueba. Medido con densidad 2,8 y 60
      anotaciones y 60 pines: misma fluidez, más dibujo en el zoom normal (~258 → ~349 ms) y menos solo muy ampliado (~334 → ~286 ms).
    - Pruebas: `resume.test.js` (servidor), `fieldtools.test.mjs`, dos en `teamsync`, una en `cloudbackup`, y casos nuevos en `photos`, `photoreport` y `roundtrip`.
282. **Inicio en PC a todo el ancho (v288)**: el usuario lo veía «muy vacío y simple»; de cinco propuestas con imágenes eligió la 1 (panel lateral). Solo desde 901 px de ancho y 541 de alto: el teléfono, también en
     horizontal, sigue igual (`.home-side`, `.home-pc`).
    - `views/homeside.js`: menú lateral (tareas de todos los proyectos con su número, fotos recientes, los 10 proyectos más recientes, nuevo, tutoriales, importar, configuración), cifras y «Para atender» (6 tareas:
      primero lo vencido, luego por fecha y por prioridad) con la última copia. Lo que ya está en el menú se quita de la página.
    - `views/homelists.js`: listas de todos los proyectos, `#/tareas/<abiertas|vencidas|verificar|mias>` y `#/fotos` (las 120 últimas; al tocar una se abre en su proyecto con `?see=`).
    - «Mis tareas» solo sale con servidor (las asignadas a la cuenta); sin él es «Tareas abiertas», porque no hay cuenta que diga cuáles son suyas.
    - Pruebas: `homepc.test.mjs`; las pantallas nuevas, en `overflow.test.mjs`. Propuestas descartadas: proyecto a la vista, tabla, seguir donde lo dejaste y semana de obra.
283. **Tutoriales nuevos, con mano y más calidad (v289)**: el usuario pidió ponerlos al día con la interfaz actual, al menos 12, más realistas y fluidos, y con una mano transparente que haga los gestos.
    - 16 en la lista (más «Recortar», que solo se abre desde su herramienta), en cuatro grupos: Planos, Fotos, Tareas y partes, Más. Nuevos: crear un proyecto y subir planos, anotar y medir en una foto, ver y
      descargar las fotos, comentar y completar una tarea, informe, partes con firma y PlanMark en el PC (apaisado, `pc: true` en la escena → `wide` en `tutcues.js` → `.tut-wide`). Los demás, grabados de nuevo.
    - **Fluidez**: grabando en directo salían unos 10-20 fotogramas por segundo. Ahora la app va 5 veces más despacio (`slowClock`: temporizadores, fotogramas, hora de los gestos; las animaciones del CSS con
      `Animation.setPlaybackRate`) y el vídeo se acelera lo mismo: 50 por segundo. En las escenas, `sleep` es tiempo del vídeo y `real`, tiempo del ordenador.
    - **Calidad**: 1080×2160 (antes 720×1440); el del PC, 1600×900.
    - **Mano** (`scripts/tutmano.mjs`, `showHand`): la primera (realista, con brazo) no le gustó; mandó de modelo la mano de icono blanca con contorno oscuro. Dibujada por código; toca con el índice y pellizca con
      índice y pulgar siguiendo los toques de verdad, se acerca antes de tocar y se aparta al terminar. En el PC se ve el puntero del ratón.
    - Encontrado al grabar y corregido: «Desde / Hasta» del informe salía siempre (la rejilla `.row2` ganaba a `hidden`) y «Completada» se partía en dos líneas al editar una tarea en el teléfono.
    - Pruebas: la de tutoriales de `app.test.mjs` pide al menos 12, los cuatro grupos y que el apaisado quepa sin deformarse en teléfono (vertical y horizontal) y PC.
284. **La mano de los tutoriales se mueve como una de verdad (v290)**: en su captura los dedos salían estirados al pellizcar, porque se alargaban hasta los dos toques. Ahora manda la postura (`handPose` en
    `scripts/tutmano.mjs`): palma quieta y tamaño fijo, índice y pulgar giran desde su nudillo y el índice se dobla al cerrarse. Los toques salen de esa misma postura, así que el gesto nunca pide más de lo que la
    mano alcanza (amplía ~2,7 veces por pellizco; para más, dos pellizcos seguidos). Grabados de nuevo los dos vídeos que pellizcan: `planos` y `modelos3d`.
    También: cerrar sesión mientras se guardaban las preferencias ya no apunta un error en el registro (hacía fallar a veces una prueba de `invites`).
285. **Cinco combinaciones de colores más, a prueba (v291)**: pidió propuestas sobrias y, tras verlas en láminas, probarlas todas. Se suman a Marino y Azul en ⚙ › Apariencia: **Grafito** (carbón y naranja), **Bosque** (verde
    y latón), **Petróleo** (azul verdoso y cobre), **Acero** (azul grisáceo y celeste) y **Cobre** (café y cobre), cada una en claro y oscuro. Variables en `css/themes.css` (se carga antes de `glass.css`) y lista en `COLORS` de
    `js/core/theme.js`, de donde salen las muestras y el color de la barra del sistema. `index.html` ya no conoce los nombres. Los botones principales en oscuro usan `--btn`. Los estados, las prioridades y lo vencido no
    cambian. La prueba «aspecto» mide el contraste de las siete, también sobre el vidrio. **Cuando elija**: borrar los bloques de las demás, sus líneas de `COLORS` y, si queda una, el selector.
286. **RFI, solicitudes de información (v292)**: el usuario los pidió como en Fieldwire, con un botón más en la barra desplegable del plano y su pestaña en el menú del proyecto.
    - **Datos**: almacén `rfis` (IndexedDB versión 9, sincronizado, en las copias y en la papelera): número, título, pregunta, quién debe responder, fecha límite, impacto en costo y en plazo, punto en el plano, fotos,
      respuestas e historial. Lógica en `project/rfis.js`. Tres estados: Abierto → Respondido (solo, al guardar una respuesta) → Cerrado; «Falta aclarar» lo reabre. Vencido = abierto y con la fecha pasada.
    - **En el plano**: botón RFI junto al de tareas; se toca el punto, se escribe la pregunta y queda una etiqueta «RFI n» con punta (las tareas son redondas). Se arrastra, se oculta en Capas y sale en el plano exportado.
    - **En el proyecto**: `#/p/:id/rfis` (`views/rfis.js`), con búsqueda, filtros con su número, Excel y los abiertos contados en el menú. Ficha única en `views/rficard.js`, también desde el pin. «Quién responde» se escribe
      aparte: en local la respuesta suele llegar por correo o en una reunión. PDF para enviarlo (`project/rfireport.js`, con el recorte del plano y las fotos). Sus fotos salen en Fotos.
    - **Permisos**: responde cualquiera que pueda editar; cambiarlo, moverlo, cerrarlo o eliminarlo, su autor o un administrador. El servidor lo comprueba (`answerOnly`), numera y junta dos respuestas dadas a la vez.
    - **Barra en horizontal**: con un botón más, la columna no cabía en 384 px de alto: en el teléfono en horizontal son dos columnas; el botón de plegar sigue en su sitio.
    - Pruebas: `rfis.test.mjs` (teléfono y PC), una en `roles.test.js`, y los RFI en `overflow`, `roundtrip` y `security`.
287. **Tutoriales de RFI y vídeos al día (v293)**: dos nuevos en el grupo «Tareas, RFI y partes»: «Crear un RFI en el plano» (`rfi`) y «Responder y cerrar un RFI» (`responder`). Con ellos son 18.
    Grabados de nuevo los diez donde se ven la barra del plano o el menú del proyecto, que ahora llevan el botón y la pestaña RFI: proyecto, planos, tareas, anotar, medir, fotos, equipos, metrar, recortar y PC.
    Los campos de fecha salían en inglés en los vídeos: el navegador que graba se abre ahora en español (`LANGUAGE`).
288. **RFI: crear y asignar, o subir el ya aprobado (v294)**: pidió dos opciones en la ventana de un RFI nuevo. Arriba se elige:
    - **Crear y asignar**: los datos de antes más «Documento del RFI» (`fileIds`, uno o varios, de cualquier tipo). Con documento, la pregunta es opcional: puede estar dentro.
    - **Subir aprobado**: solo título y documento (obligatorio), sin pregunta, responsable ni fecha. Estado nuevo **Aprobado** (`approved`), con su filtro y su color en el plano; su ficha no tiene respuestas.
    - El título se rellena con el nombre del archivo. En la ficha: abrir, añadir y quitar documentos. Al enviar un RFI en PDF, las páginas de sus documentos PDF van al final (si uno está protegido, avisa); de uno
      aprobado se envía su propio documento. Los documentos entran en las copias y se borran con el RFI. Tutorial `rfi` grabado de nuevo.
    - Pruebas: una más en `rfis.test.mjs` (teléfono y PC) y el documento en `roundtrip`.
289. **Especificaciones del proyecto y chat que busca y cita (v295)**: pidió una pestaña solo en el menú del proyecto para el EDI y otros documentos, con un chat sin conexión que los lea. Se le explicaron las opciones y eligió «buscar y
    citar»: enseña el párrafo original, no redacta ni resume (una IA que redacte necesitaría internet, o un modelo de varios GB que su teléfono no mueve bien).
    - **Datos**: almacén `specs` (IndexedDB versión 10, sincronizado, en copias y papelera): nombre, carpeta y archivo. Lo sube quien puede editar; lo cambia o elimina su autor o un administrador (también en el servidor).
    - **Lectura** (`project/spectext.js`): cada documento se parte en párrafos con su página, apartado y sitio. PDF con pdf.js, sin índice ni encabezados repetidos; Word y Excel abriendo su .zip (`zipEntries`), las tablas por filas con su
      cabecera; imágenes y páginas escaneadas con el OCR, una a una en segundo plano. El texto queda en `meta` (`spectext:v1:<fileId>`), solo en el dispositivo: no se copia ni se sincroniza, se rehace del archivo.
    - **Búsqueda** (`project/specsearch.js`): palabras sin plural, familia («aislante» y «aislamiento»), sinónimos de obra en español e inglés (lista `SYNONYMS`, ampliable), erratas de una letra, BM25 y peso de las palabras que se
      cubren. «¿Y los soportes?» sigue con la pregunta anterior. Si solo encuentra parte, lo avisa; si no, lo dice. De una tabla enseña la cabecera y la fila. El índice se hace por tandas: 1500 páginas, ~0,4 s (1,7 s con la CPU a la cuarta parte) sin
      parar la pantalla; cada pregunta, centésimas.
    - **Pantalla** (`views/specs.js`, `specchat.js`, `specreader.js`): en el teléfono, pestañas Documentos y Preguntar; en PC, juntos. La cita abre su página con el párrafo marcado. Las 20 últimas preguntas se recuerdan.
    - Común que se reutiliza: `zoomStage` (ampliar y mover, sacado de `photoannotate.js`) y `openPageReader` (`ocr.js`).
    - Pruebas: `specs.test.mjs` (teléfono y PC, con PDF, página escaneada, Word y Excel reales), permisos en `roles.test.js`, y en `overflow`, `roundtrip` y `security`.
290. **Buscador de Especificaciones más preciso (v296)**: pidió un algoritmo mejor, también sin conexión. Primero se hizo un examen (`tests/fixtures/specexam.mjs`): cuatro documentos inventados, 153 preguntas con respuesta y 20 sin ella, escritas
    como se preguntaría en obra. Resultado, antes → después: párrafo correcto el primero 130 → 146 de 153; entre los tres primeros 138 → 152; primero y presentado como respuesta segura 85 → 137; sin respuesta, dicho así, 18 → 19 de 20.
    En las últimas 25 preguntas, escritas con el buscador ya ajustado: 21 → 23 el primero.
    - **Qué medida se pregunta** (`expects` y `measures` en `project/specwords.js`): «¿qué voltaje…?» busca voltios aunque el párrafo no diga «voltaje»; «¿cada cuánto…?», una frecuencia o metros; «¿cuántas copias?», «tres copias».
    - **Frase a frase**: los 80 mejores párrafos se releen por frases; gana el que junta los conceptos en una y trae el dato. Esa frase sale en negrita y el dato, señalado. Si el dato está en la frase siguiente, también entra.
    - **Palabras**: familias con verbos irregulares («sueldan» y «soldadura»), unos 150 grupos de sinónimos, expresiones («pozo a tierra», «as built»), siglas que define el propio documento («UMA: …»), dos erratas en palabras largas.
    - **Seguridad**: si falta lo principal de la pregunta o el párrafo no trae la medida, avisa de que no está seguro («color de las puertas» no lo contesta el color de las rejillas).
    - **Lectura** (`spectext.js`, `READER` 2): en los PDF los títulos se reconocen por el tamaño de letra y cada párrafo sabe en qué apartados está; los puntos de una lista ya no se toman por títulos. Los documentos ya subidos se releen solos,
      sin repetir el reconocimiento de las páginas escaneadas. Al cambiar la lectura, subir `READER`.
    - Corregido: preguntar antes de que se leyera ningún documento dejaba el chat en «Buscando…» (v295). Y al terminar de leer, las respuestas que ya estaban se rehacen solas.
    - No se usó un modelo de IA de significado: descargaría más de 100 MB y tardaría minutos en preparar cada documento en su teléfono.
    - Pruebas: `specsearch.test.mjs` (el examen, sin navegador: falla si un cambio lo empeora) y la relectura en `specs.test.mjs`.
291. **Auditoría general (v297)**: la habitual (`docs/prompt-auditoria-completa.md`), centrada en lo nuevo desde la nº 266 (v272 → v296). Informe: `docs/PlanMark-auditoria-general-2027-01.pdf`. Seis fallos, corregidos:
    - **Alta, equipo**: al caducar o vaciar la papelera, el dispositivo de un miembro borraba las fotos y documentos de tareas, RFI y especificaciones de otras personas, y el servidor no le dejaba borrar lo demás: quedaban sin sus fotos.
      Ahora cada uno solo borra lo que puede (`canPurge`, `canPurgeTask`), y un administrador puede eliminar una tarea ajena si ya está en la papelera (antes nadie más que su autor: se quedaba para siempre).
    - **Media**: al importar un proyecto en .json, la fecha de cada foto pasaba a ser la del día. Ahora viaja en la copia (las .zip ya la llevaban).
    - **Baja**: un archivo borrado desde otro dispositivo dejaba en este su miniatura, su vista, su mapa y su texto leído (`forgetFile`); y un proyecto borrado, las preguntas del chat. Nombres de descarga con tildes en RFI y especificaciones
      (`fileSafeName`, conserva los espacios). Textos con poco contraste: «Sin logo» en oscuro (1,5), filtros de RFI, cita marcada en oscuro y «beta» activa. Las cifras del proyecto contaban tareas y modelos de la papelera.
    - Revisado sin fallos: actualizar de la v272 a la actual con datos, memoria en las pantallas nuevas, textos peligrosos, 13 pantallas en las siete combinaciones de colores (axe-core), 200 usuarios, 200 planos + 500 tareas + 300 RFI. README al día.
    - Se rompieron 4 puntos del servidor: 3 detectados; para el cuarto (reenviar respuestas viejas de un RFI) se añadió la prueba. Una vez de unas 20, la prueba de deslizar (nº 265) vio faltar la etiqueta de un equipo un fotograma, con el
      contenedor cargado; no se pudo repetir: ahora la prueba anota qué había en pantalla.
    - Pruebas nuevas: una en `roles.test.js`, una en `teamsync`, y ampliadas `roundtrip`, `specs` y `rfis`.
292. **Colores como los de Buk, solo dos combinaciones (v298)**: mandó una captura de un anuncio de esa app de RR. HH. y pidió ver sus colores antes de aplicarlos. De dos propuestas con pantallas reales pidió las dos y quitar las siete que estaban a prueba (nº 228 y 285):
    - **Azul vivo** (`vivo`, por defecto, en `:root`): encabezados, «+» y botones `#0152f0` (un punto más oscuro que el de Buk, `#015aff`, para que el blanco se lea al sol), menú blanco y fondo azul muy suave.
    - **Azul marino** (`profundo`): encabezados `#040681` y menú `#040668`. En oscuro las dos son la misma, y Apariencia lo dice.
    - Claves nuevas a propósito: quien tenía guardada una de las anteriores (también «marino») ve la de por defecto. `css/themes.css` ya no existe. Estados, prioridades y lo vencido no cambian.
    - Con `--fill` igual que `--bar`, el asa de las ventanas, el borde de los botones de la ficha y el aviso de sincronización desaparecían: pasan a `--bar-line`.
    - Color de la barra del sistema, manifiesto, app de Play Store y páginas legales, al nuevo azul. Los tutoriales se graban de nuevo aparte (nº 294).
    - Pruebas: la de «aspecto» mide el contraste de las dos, también sobre el vidrio (mínimo 4,5 en encabezados y botones; antes 7, que un azul vivo no da), que la muestra es la que se aplica y que las claves quitadas caen en la de por defecto. axe-core, sin fallos en 13 pantallas.
293. **Barra de Planos sin «Nueva carpeta» (v299)**: con una captura pidió quitar ese botón de arriba por estar de más y agrandar los de al lado. Descargar, plegar y papelera pasan en el teléfono de ~31-37 px de ancho a 48×48, con el
    icono más grande; el buscador se queda con el resto y recorta su texto con «…». Una carpeta se crea con «+», con el recuadro al final de la lista o con ⋮ de una carpeta (subcarpeta); en un proyecto vacío, con un botón junto a «Seleccionar
    archivos» (en el PC no hay «+»). Prueba en `plansmove.test.mjs`, teléfono y PC.
294. **Tutoriales con los colores nuevos (v300)**: los 19 vídeos y sus portadas, grabados de nuevo con Azul vivo y la barra de Planos del nº 293. Sin cambios en los guiones. Grabarlos todos tarda ~25 min; no lanzar las pruebas a la vez, o los
    movimientos salen a saltos.
295. **Dos colores más para el tema oscuro: Ciruela y Aurora (v301)**: los pidió con dos capturas de referencia y los vio antes con pantallas reales. Se suman a los que había:
    - Cada tema tiene sus colores y recuerda el elegido: Claro, Azul vivo y Azul marino (`obraplan.colores`); Oscuro, **Azul noche** (el de antes, por defecto), **Ciruela** (ciruela casi negro, tarjetas malva, naranja) y **Aurora** (fondo del
      verde azulado al morado y al magenta, tarjetas oscuras translúcidas, ámbar), en `obraplan.coloresOscuro`. Apariencia solo enseña los del tema que se ve. `COLORS` de `theme.js` va ahora por tema.
    - Variables en `styles.css` y `glass.css`, detrás de las de `[data-theme="dark"]`. El texto de los botones principales en oscuro es `--on-btn` (oscuro sobre naranja o ámbar: el blanco no se lee). Lo vencido pasa a rosa rojizo para que no
      se confunda con el acento. El degradado de Aurora es el fondo fijo de la app (autorizado: «nada de degradados, salvo el fondo»); el visor de planos sigue liso.
    - Pruebas: «aspecto» recorre los cinco, también sobre el vidrio, y comprueba que cada tema recuerda el suyo. axe-core encontró tres textos justos (vencido en Ciruela, resaltado de Especificaciones y menú de Aurora), corregidos.
    - **Visores retenidos en memoria (fallo antiguo, ya en la v297)**: al pasar las pruebas con la máquina cargada falló la de memoria. Al salir de un plano antes de que llegara la vista ligera de un vecino, `sheetnav.js` la colocaba en el visor ya
      cerrado; como la caché conserva ese lienzo, retenía el visor entero (1-3 a la vez). Ahora no se coloca si el visor ya no está. La prueba abre un plano, retrasa las vistas y sale enseguida: falla siempre sin el arreglo; su límite baja de
      1500 a 900 elementos, porque con 1500 cabía un visor entero.
296. **Ciruela y Aurora también en el tema claro (v302)**: pidió la versión clara de los dos colores del nº 295. Claro pasa a tener cuatro: Azul vivo (por defecto), Azul marino, **Ciruela** (`ciruela-claro`: encabezados `#453a54`, fondo lila
    y melocotón muy suave, botones naranja) y **Aurora** (`aurora-claro`: encabezados `#3b1f63`, el mismo degradado en pastel, botones ámbar).
    - Sus identificadores son distintos de los oscuros porque `data-colors` no mira el tema. Los botones naranja y ámbar llevan texto oscuro (`--on-btn`), como en oscuro; los textos de acento son más oscuros que los botones para que se lean.
    - Pruebas: «aspecto» recorre los siete en teléfono y PC y mide también el acento sobre su fondo suave; axe-core sin fallos de contraste.
297. **Deslizadores de grosor, letra y atenuación (v303)**: con una captura de la barra «Seleccionada» pidió cambiar deslizando el grosor de una línea ya hecha, el tamaño de un texto y el grosor y la atenuación de un resaltado.
    - En la barra de la selección y en «Color, grosor y letra» (donde sustituyen a los tres grosores fijos), en los planos y en las fotos: líneas y formas, **Grosor**; texto, **Tamaño de letra**; rotulador y zona, **Grosor** y **Atenuación**
      (0-95 %, más = más tenue); medidas ya hechas, grosor y letra. `js/plans/stylesliders.js` los pinta y `styles()` de `markup.js` dice cuáles tocan.
    - Se ve al instante mientras se desliza (solo se redibuja esa anotación) y se guarda **una vez al soltar**: un solo paso de deshacer. El recorrido de los tamaños es proporcional y va en píxeles de pantalla, como al dibujar; se recoloca al
      ampliar, y se alarga si la línea se hizo con otro zoom.
    - Dato nuevo `opacity` en rotulador y zona (`inkOpacity`; sin él, la de siempre), también en el PDF exportado y en `CODE_KEY`. El rotulador, la letra y el lápiz recuerdan cada uno su tamaño.
    - Pruebas: arrastre real con dedo y ratón en `viewer.test.mjs` (línea, zona, texto y lo siguiente que se dibuja), `photoeditor` y la atenuación en el PDF (`correctness`). Tutorial «Dibujar y resaltar» grabado de nuevo.
298. **Aviso al añadir un RFI (v304)**: con una captura pidió que «Toca el punto del plano de tu pregunta» hablara de RFI: ahora «Toca el plano para añadir un RFI», como el de las tareas. Tutorial «rfi» grabado de nuevo.
299. **Nada se envía fuera de la app (v305)**: pidió desactivar todo lo de WhatsApp porque la información del proyecto debe quedarse en las cuentas; las descargas de copias siguen mientras no haya servidor.
    - Quitado: «Compartir copia» y sus partes (nº 223-224), «Compartir proyecto» con enlace o QR y «Recibir un proyecto» (nº 128, también como destino de otras apps en el manifiesto), compartir la foto anotada, el envío del PDF de un RFI (ahora
      solo se descarga), compartir los códigos de recuperación, el botón «Compartir…» de los comentarios y el de las invitaciones. De una invitación queda «Copiar enlace»: no lleva datos y solo sirve para el correo invitado.
    - Las copias en PDF que el usuario ya tenga se siguen restaurando: `backuppdf.js` solo lee; el código que las creaba está en `tests/e2e/fixtures/backuppdf.mjs`. El QR de los dos pasos pasó a `core/qr.js`. Un enlace antiguo `#/recibir`
      abre el inicio, y el service worker borra la caché `obraplan-inbox`.
    - Siguen las descargas de trabajo: copias, planos en PDF, fotos, informes y Excel. Propuesto para cuando haya servidor: que solo las haga quien diga el administrador, y quitar las copias a los demás roles.
    - Pruebas: `noshare.test.mjs` (sustituye a `share`): el código no usa el menú «Compartir» y ninguna pantalla lo ofrece, en teléfono y PC. Tutoriales «rfi» y «editarfoto», grabados de nuevo.
300. **Peso de fotos y vídeos, y casilla «Original» en la cámara (v306)**: con una captura del visor pidió ver ahí el peso (KB, MB o GB) y, en la cámara, poder desmarcar la foto original para guardarla optimizada.
    - Peso arriba a la izquierda en todos los visores (plano, tareas, equipos, partes, RFI, Fotos y papelera): lo pone `mountAnnotatedPhoto` cuando es `zoomable` (`addWeight`, `fileSize` de `db.js`). Es lo que pesa el archivo guardado.
    - Casilla «Original» junto a la resolución: es el mismo ajuste que ⚙ › Fotos y cámara (`photoQuality`) y cada foto lleva el que estaba marcado al hacerla (`file.quality`). Sin marcar, 2560 px; si la foto ya pesaba menos que la recomprimida, se
      queda la suya.
    - Los vídeos no cambian: se hizo también para ellos (1080p) y el usuario prefirió que sigan **siempre** a 720p y 30 fps; en modo Vídeo la casilla no sale. No volver a proponerlo.
    - Pruebas en `camera.test.mjs` (teléfono y PC). Tutoriales «fotos», «album» y «editarfoto», grabados de nuevo.
301. **Ventana de fotos y vídeos nueva, la misma en toda la app (v307)**: pidió que la ventana ocupara menos pantalla; vio tamaños del 60 al 95 % y después cuatro diseños al 85-90 %, y aprobó «ajustada a la foto» en el teléfono y «ficha» en PC.
    - `js/media/mediawindow.js` (`openMediaWindow`) sustituye a los seis visores que había escritos aparte (plano, Equipos, tareas, partes, RFI y Fotos). Cada uno solo dice su título, sus datos y sus botones (`describe`).
    - Teléfono: como mucho el 90 % del ancho y del alto, con la forma de la foto; arriba, peso y fecha, ‹ 1 de 2 › y ✕; abajo, Descargar, Anotar, Añadir y Más. Nada tapa la foto: los botones − 100 % + solo salen con ratón. PC: 85 % de lo de antes, foto a
      la izquierda y datos, descripción y botones a la derecha. Teléfono en horizontal: pantalla completa. El editor de anotaciones no cambia.
    - No se ve hasta saber la forma de la primera foto (así no salta) y al pasar de foto **solo crece**: si encogiera, ‹ › se moverían y el toque siguiente caería fuera y la cerraría. Mientras se lee la siguiente queda la anterior apagada y los botones
      esperan, para no descargar ni anotar la que no es.
    - De paso: en tareas, partes y RFI ya se pasa de una foto a otra y se descarga; en `modal()`, arrastrar desde dentro y soltar fuera no cierra la ventana, y la opción `focus: false`; la barra de un vídeo vertical salía cortada por abajo.
    - La papelera y los adjuntos del plano siguen con su ventana: son listas y vistas previas con otras acciones.
    - Pruebas: `photowindow.test.mjs` (tareas, partes, RFI, giro, tocar fuera) y las de `viewer`, `equipment`, `camera` y `photos` al día. Tutoriales «fotos», «album» y «editarfoto», grabados de nuevo.
302. **Ónix, color nuevo del tema oscuro (v308)**: pidió un tema de negros profundos con bordes gris plata, moderno pero sobrio. Vio dos versiones con pantallas reales y se aplicó la recomendada, toda en negro y plata (la otra llevaba botones azul acero).
    - Clave `onix` en `COLORS.dark`, sin cambiar el que viene por defecto (Azul noche). Fondo `#000000`, tarjetas `#0b0c0e` con borde plata fino (`--card-line`), botones `#d5dae0` con letra negra. Como todo es negro, encabezados y ventanas llevan una
      línea plata (`glass.css`). Estados y vencidas conservan su color. Es el único tema con bordes así: en los demás siguen rechazados (nº 229).
    - Las muestras «Claro» y «Oscuro» de Apariencia enseñan ahora los colores elegidos en cada tema; antes la oscura salía siempre azul.
    - Prueba «aspecto» ampliada: contraste de los ocho colores, también sobre el vidrio, y la muestra de arriba.
303. **Ónix también en el tema claro (v309)**: lo pidió tras aprobar el oscuro; eligió la versión con encabezado negro (la otra lo llevaba blanco). Clave `onix-claro`; el que viene por defecto sigue siendo Azul vivo.
    - Fondo gris muy claro, tarjetas blancas con borde plata fino, encabezados y botones negros. El encabezado va opaco (`--bar-glass: var(--bar)`): con la transparencia de los demás, el negro se veía gris.
    - Prueba «aspecto» ampliada a los nueve colores.
