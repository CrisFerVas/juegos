# PlanMark · Gestión de obra

Aplicación web para gestionar proyectos de construcción:
planos con tareas ancladas, listas de pendientes, seguimiento por responsable y equipo de obra.

Funciona en el navegador (escritorio, tablet y móvil) de dos maneras:

- **Modo equipo (con servidor)**: cuentas de usuario, proyectos compartidos con roles y sincronización entre dispositivos.
  Se sigue pudiendo trabajar sin conexión; los cambios se envían al recuperarla.
- **Modo local (sin servidor)**: si la app se abre desde un hosting estático, todo se guarda sólo en ese navegador.

## Funcionalidades

| Módulo | Qué incluye |
| --- | --- |
| **Proyectos** | Crear varios proyectos, proyecto de ejemplo (un edificio con su modelo 3D, un plano por piso y tareas), importar copias. |
| **Panel** | Indicadores (abiertas, vencidas, cerradas en 7 días), avance de tareas, tareas por estado / responsable / categoría, vencidas, próximos vencimientos y actividad reciente. |
| **Planos** | Subida de PDF (cada página se convierte en un plano) e imágenes **conservando la calidad original**: se guarda el PDF y, al hacer zoom, la zona visible se redibuja en vectorial a la resolución de la pantalla. Las imágenes se guardan sin recomprimir. Además, carpetas por disciplina, búsqueda, nuevas versiones del plano manteniendo la posición de las tareas. |
| **Visor de planos** | Zoom y desplazamiento (rueda, arrastre, pellizco en móvil), crear tareas tocando el plano, pines de colores por estado con número, arrastrar pines para reubicar, filtros por estado, lista lateral de tareas del plano. |
| **Anotaciones** | Modo “Anotar” en el visor: lápiz, rotulador fluorescente, línea, flecha, rectángulo, elipse, nube de revisión, texto y borrador; 10 colores, deslizadores de grosor, tamaño de letra y atenuación del resaltado (también en lo ya dibujado) y deshacer. **Pulsación larga** sobre una anotación para seleccionarla: moverla, redimensionarla con tiradores, cambiarle el color o eliminarla. Se guardan con el plano, se sincronizan con el equipo y se pueden mostrar u ocultar. |
| **Fotos en el plano** | Botón 📷 Foto: se toca el punto del plano y se elige **abrir la cámara** (trasera, en móvil/tablet) o **subir desde el dispositivo** (varias a la vez). Iconos de cámara con contador, visor a pantalla completa con deslizamiento, descripción, añadir más fotos y crear una tarea con ellas. Las fotos se pueden **ampliar** al verlas: pellizco con dos dedos o doble toque en el móvil y **Ctrl + rueda** del ratón en el PC (botones −/+ también); con zoom se desplazan arrastrando. En la cámara de la app, el botón de **Mpx** (arriba) permite elegir entre las cámaras del teléfono con su resolución máxima, y se hace **zoom** con dos dedos o con el botón 1×/2×/5×. Tres botones de **flash**: apagado, flash al hacer la foto o siempre encendido (linterna). Las fotos se guardan en la **resolución máxima de la cámara** del dispositivo (en Ajustes se puede elegir «Optimizada» para gastar menos datos). En el plano, los botones **↶ ↷** deshacen o rehacen lo último: borrar o mover fotos, anotaciones y pines de tareas. **Mantén pulsada una foto** del plano para abrir su menú: ver, **mover** (toca el nuevo punto o arrástrala) o **eliminar**. **Anotar fotos** con una barra a la derecha, sobre la foto: lápiz y rotulador, flecha y formas, **medida** (se arrastra de un punto a otro y se agrega una descripción libre, por ejemplo «4.80 m»; tócala para cambiarla), texto, color y grosor, mover, eliminar, deshacer y rehacer; con **compartir** la foto ya anotada y una **lupa** junto al dedo al dibujar; en los planos, la herramienta **Recortar resaltado** coloca un recuadro ajustable para borrar lo que se sale de un resaltado («Borrar dentro») o dejar solo lo de dentro; **zoom** con dos dedos (o rueda del ratón) y botones −/+/100% para dibujar los detalles. |
| **Carpetas y subcarpetas** | En Planos: «＋ Carpeta» / «＋ Subcarpeta» para dividir especialidades y subespecialidades (p. ej. Instalaciones › Climatización › Ventilación). Se navega tocando las carpetas, con ruta arriba; el menú ⋯ de cada carpeta permite renombrarla, moverla o eliminarla (sus planos pasan a la carpeta superior). Al subir planos se elige la carpeta o se crea una subcarpeta nueva. |
| **Avisos de tareas** | Ajustes › Avisos de tareas pendientes: notificaciones 4 veces al día para las urgentes (prioridad alta) y 2 para las de prioridad media, de lunes a viernes entre 8:00 y 15:00 (configurable). Una tarea pasa a urgente cuando falta 1 día o menos para su fecha límite. Tocar el aviso abre la tarea. Sin servidor, llegan con la app abierta o en segundo plano; instalada en Android, también con ella cerrada (cuando el sistema lo permite). |
| **Botón Atrás del móvil** | Cierra lo que esté abierto encima (foto, diálogo, cámara, editor de anotaciones, ficha de tarea) y te deja en el plano o pantalla donde estabas, en lugar de salir de ella. |
| **Descargar planos en PDF** | Botón ⤓ en el visor (plano actual) o «Descargar PDF» en Planos (elegir varios, un solo PDF). Mantiene la **calidad original**: la página del PDF se copia tal cual (vectorial) y las anotaciones, mediciones y pines de tareas se dibujan encima también en vectorial; las imágenes se incrustan sin recomprimir. |
| **Mediciones** | Calibración de la escala del plano con una cota conocida o con la escala de impresión (1:50, 1:100…, usando el tamaño real del papel del PDF). Herramientas de distancia, recorrido (suma de tramos) y área en m², que se recalculan si cambia la escala. En Ajustes del proyecto se pone una escala general para todos los planos midiendo entre dos columnas; un plano puede tener la suya. |
| **Fotos** | Todas las fotos y vídeos del proyecto (planos, tareas, equipos, tableros y partes) por carpeta y plano. Cada una dice dónde está y lleva a su punto en el plano. Se descargan una a una con el icono de su miniatura, todas, una carpeta, un plano o las que se elijan (.zip ordenado en carpetas). Las carpetas y los planos se pueden plegar. |
| **Metrados (beta)** | En pruebas. Trazar en el plano el recorrido de cada partida (ductos, tuberías, bandejas) y pintar lo ejecutado; tocando un recorrido se cambia su **distancia** (arrastrando sus puntos o escribiendo los metros); sección con metros, avance por semana y por mes y Excel. |
| **Versiones y comparación** | Historial de versiones de cada plano. Comparación por **superposición** (rojo = eliminado, azul = nuevo, gris = sin cambios) o **cortina** deslizante; al hacer zoom se recalcula nítida desde los PDF originales. |
| **Partes e inspecciones** | Parte diario de obra (clima, personal por empresa, trabajos, materiales, incidencias), inspección de calidad y checklist de seguridad con **Conforme / No conforme / N/A**. Plantillas propias editables. Fotos, **firma con el dedo**, cierre del parte, **crear tarea desde una no conformidad** e impresión / PDF. |
| **Tareas** | Estados (prioridad alta/media/baja, completada, verificada), responsable, categoría, fechas, ubicación, etiquetas, descripción, lista de verificación, fotos (cámara del móvil), comentarios e historial automático de cambios. |
| **Lista y tablero** | Filtros (texto, estado, categoría, responsable, plano, vencidas), ordenación, vista Kanban con arrastrar y soltar, acciones masivas (estado, asignación, eliminar). |
| **RFI** | Solicitudes de información numeradas: pregunta, quién debe responder, fecha límite e impacto en costo y plazo, con su punto en el plano, fotos y respuestas (Abierto, Respondido, Cerrado). Se crean desde el plano o desde el menú del proyecto, se envían en **PDF** y el registro se descarga en **Excel**. |
| **Especificaciones del proyecto** | EDI, especificaciones técnicas, memorias y normas por carpetas. Se les pregunta en un chat que funciona sin conexión: muestra el párrafo original que responde, con su documento y página, y lo abre marcado. No redacta ni resume. Lee PDF (también escaneados), Word .docx, Excel .xlsx, texto e imágenes; los demás archivos solo se guardan |
| **Informes** | Exportación a CSV (compatible con Excel) e **informe fotográfico en PDF o Word** (Tareas › Informe): fotos de las tareas y de los planos por fechas, con anotaciones, fecha y hora y recorte del plano con la ubicación. Las fotos marcadas **Antes** y **Después** (al editar la tarea, tocando la foto) salen en dos columnas, y la cabecera lleva los **logos** de la empresa y del cliente (Ajustes del proyecto). |
| **Notas de voz** | En los comentarios de una tarea, el micrófono graba una nota de voz que se escucha en la ficha y se sincroniza como las fotos. |
| **Personas** | Quién participa, con rol, empresa, contacto y color; recuento de tareas abiertas por persona. |
| **Ajustes** | Datos del proyecto, categorías personalizadas, nombre del usuario, copia de seguridad completa (.json con planos y fotos) y borrado del proyecto. |
| **Cuentas y accesos** | Registro con email y contraseña; acceso a cada proyecto como **Administrador**, **Miembro** o **Seguidor** (solo lectura). Se invita **por proyecto**, con el correo de la persona y el rol que tendrá: recibe un correo (o su enlace personal por WhatsApp), que solo sirve para ese correo y caduca en 7 días. Nadie puede cambiar su propio rol. Quien crea el proyecto es su **propietario**: nadie puede quitarlo y solo él puede eliminar el proyecto. Al unirse, la persona aparece en **Personas**. Las cuentas nuevas confirman su correo con un código. **Mi cuenta**: cambiar nombre, email y contraseña, ver los dispositivos con sesión abierta y cerrarlos, códigos de recuperación de un solo uso y eliminar la cuenta. «¿Olvidaste tu contraseña?» con un código de recuperación o uno que genere el administrador del servidor. Bloqueo temporal tras 8 intentos fallidos. **Verificación en dos pasos** con una aplicación de códigos gratuita, aviso por correo de accesos nuevos y **Descargar mis datos**. |
| **Sincronización** | Local primero: todo se guarda en el dispositivo y se sincroniza en segundo plano (cada 15 s, al volver la conexión y al editar). Indicador de estado y cambios pendientes. Los comentarios simultáneos se fusionan y los números de tarea duplicados se renumeran. |
| **Interfaz** | En el móvil, menú lateral **☰** con las secciones y accesos a tareas abiertas, vencidas, «mis tareas» y todas (con su número); botón flotante **+**. Planos en **carpetas desplegables** con miniaturas y menú ⋮ por carpeta. Visor con barra superior (plano, capas 👁, menú ⋮), **barra vertical de herramientas** a la derecha (tarea, foto, anotar, deshacer/rehacer; se puede plegar) y la versión del plano abajo a la izquierda (tócala para comparar). Al anotar, las herramientas se agrupan y despliegan a la izquierda (dibujo, formas, medición, color y grosor). |
| **PDF de varias páginas** | Al subir un PDF con varios planos, la app avisa y pregunta qué hacer con ese archivo: **separarlo** en planos individuales o **mantenerlo como un solo documento** (un elemento en la lista; en el visor se pasa de página con ‹ ›). Un documento se puede separar después desde su menú ⋮. |
| **Enlaces y adjuntos** | Botón 🔗 del visor: **enlace a otro plano** (un punto con el nombre del plano; al tocarlo se abre) y **adjuntar videos o archivos** en un punto del plano (grabar con la cámara o elegir videos, PDF, documentos...). Los videos se reducen a **720p y 30 fps** antes de guardarlos para que pesen poco. Mantén pulsado un enlace o adjunto para moverlo, cambiarlo o eliminarlo. |
| **Aspecto** | Azul sobre fondo claro, con barras y ventanas de vidrio. ⚙ › Apariencia: Claro u Oscuro (hasta elegir, el del dispositivo) y colores para cada uno: Azul vivo, Azul marino, Ciruela y Aurora en claro; Azul noche, Ciruela y Aurora en oscuro. |
| **Copia de seguridad** | ⚙ › Copia de seguridad, con dos opciones. **En este dispositivo**: «Guardar copia» (todo en un solo .zip en Descargas), «Compartir copia» (WhatsApp, correo…: va dentro de un PDF, en partes si pesa más de 50 MB) y «Restaurar copia» (.zip, PDF o varias juntas); con la casilla marcada guarda sola cada día lo que cambió. **En el servidor**: en proceso, hasta publicar el servidor. |
| **Configuración de la app** | Botón ⚙ arriba a la derecha: perfil, fotos y cámara, avisos, copia de seguridad, almacenamiento, versión y **Restablecer la app** (deja la configuración como recién instalada sin borrar proyectos). Con cuenta en el servidor, tus preferencias se aplican solas en cualquier dispositivo; sin servidor, viajan en la copia de seguridad. |
| **Papelera** | Al eliminar un plano o documento, la tarjeta se dobla como un papel y va a la **Papelera** (menú ☰ o botón 🗑 en Planos), con «Deshacer» al momento. Desde la Papelera se restaura o se elimina definitivamente; lo que lleva más de 30 días se borra solo. También van ahí las tareas, los RFI, las especificaciones, las fotos, los adjuntos, los enlaces y los modelos, con vista previa. En un equipo, lo que creó otra persona solo lo eliminan ella o un administrador. |
| **PWA** | Instalable en el móvil como app y utilizable sin conexión. |
| **Equipos y tableros** | Elementos agregados a mano en el plano («+ Agregar»), con categorías propias, estados configurables que se marcan por separado, ficha con notas y fotos, lista por carpeta, aviso de los que faltan ubicar, exportación a Excel y descarga de fotos en carpetas. Los tableros van en su propia sección. |
| **Buscar texto y OCR** | Búsqueda del texto escrito dentro de los PDF y reconocimiento (OCR) del texto dibujado como líneas, automático al subir planos que lo necesiten; citas a otros planos («VER A-501») que se abren al tocarlas. |
| **Modelos 3D** | Visor de FBX, IFC, GLB y OBJ (también comprimidos) con capas, cortes, vistas guardadas, propiedades IFC, mediciones al estilo Navisworks y un modelo de ejemplo generado en el teléfono. |

## Cómo ejecutarla

### Modo equipo (recomendado)

Requiere **Node.js 22.5 o superior** (sin dependencias: usa el SQLite integrado en Node).

```bash
npm start            # http://localhost:3000
npm test             # todo: comprobaciones + pruebas de la API + pruebas de la app (Playwright)
```

Variables de entorno:

| Variable | Por defecto | Para qué |
| --- | --- | --- |
| `PORT`, `HOST` | 3000, 0.0.0.0 | Dónde escucha |
| `DATA_DIR` | `./data` | Base de datos SQLite, archivos subidos y copias en la nube |
| `TRUST_PROXY` | (no) | Número de proxies delante del servidor: `1` detrás de Render, Fly.io, nginx…; `2` si además usas Cloudflare: así el límite de intentos de acceso es por la IP real de cada persona y no bloquea a todos a la vez |
| `CORS_ORIGINS` | `*` | Webs que pueden usar la API (la app en GitHub Pages para la copia en la nube), p. ej. `https://crisfervas.github.io` |
| `SMTP_URL` | (no) | Servidor de correo, p. ej. `smtps://usuario:clave@smtp.tudominio.pe:465` (o `smtp://…:587`, con STARTTLS; los símbolos de la clave, codificados: `@` → `%40`). Con él se envían las invitaciones y los códigos, y **se exige confirmar el correo**. Sin él, el administrador comparte el enlace de cada invitación |
| `MAIL_FROM` | usuario de `SMTP_URL` | Remitente: `PlanMark <avisos@tudominio.pe>` |
| `APP_URL` | (no) | Dirección pública de la app (`https://…`), para los enlaces de los correos. Obligatoria con `SMTP_URL` |
| `BACKUP_QUOTA_GB` | 20 | Espacio de copias en la nube por usuario |
| `PROJECT_QUOTA_GB` | 50 | Espacio de archivos por proyecto (0 = sin límite) |
| `MIN_FREE_GB` | 1 | Lo que se deja siempre libre en el disco: al llegar ahí solo se paran las subidas de archivos |
| `CUENTAS` | (cualquiera) | Correos que pueden crear cuenta sin invitación, separados por comas |
| `RESPONSABLE`, `CONTACTO`, `DOMICILIO`, `PAIS_DATOS` | (no) | Datos que salen en `/privacidad`, `/terminos` y `/eliminar-cuenta` |
| `ANDROID_PAQUETE`, `ANDROID_HUELLA` | (no) | Unen la web con la app de Play Store |
| `SNAPSHOT_DAYS` | 7 | Copias diarias de la base de datos en `DATA_DIR/snapshots` (0 = ninguna). Los archivos (planos, fotos) necesitan la copia del disco del alojamiento |

**Copia en la nube**: (en la app sale «En proceso»; se activa en `serverOpen`, `js/backup/backupui.js`): cada usuario guarda copias en el servidor, solas cada 2 h
mientras usa la app y solo si hay cambios: se suben solo los archivos nuevos y las filas de datos que cambiaron, y el servidor las
aplica sobre la copia anterior y guarda cada versión completa (las últimas 10 y la última de cada día del último mes; datos
comprimidos en la base de datos y archivos en `DATA_DIR/backups/`). Funciona también desde la app en modo local (GitHub Pages) indicando la dirección del servidor, que debe
tener HTTPS.

Prueba de carga (servidor temporal, no toca `./data`): `npm run carga -- 200 100` (200 usuarios, 100 tareas cada uno).
La primera persona que crea un proyecto es su administradora; desde **Personas → Acceso al proyecto → Invitar** (o en el menú ⋮ del proyecto) invita a las demás.

Si alguien olvida la contraseña y no guardó sus códigos de recuperación, quien gestiona el servidor puede darle un código
de restablecimiento (un solo uso, 24 h por defecto):

```bash
npm run admin -- reset-password persona@empresa.com [horas]
npm run admin -- users          # lista de cuentas
npm run admin -- actividad [email] [cuántos]   # registro de seguridad: accesos, contraseñas, permisos
npm run admin -- quitar-dos-pasos <email>      # perdió el teléfono y los códigos
npm run admin -- probar-correo <email>         # comprueba el servicio de correo
```

Con Docker:

```bash
docker build -t obraplan .
docker run -p 3000:3000 -v obraplan-data:/data obraplan
```

**Para publicarla paso a paso** (servidor, dominio, correo y Play Store): [`docs/publicar.md`](docs/publicar.md); `despliegue/instalar.sh` lo instala todo en un Ubuntu vacío.

**Para un servidor abierto a internet**, seguir [`docs/seguridad/servidor.md`](docs/seguridad/servidor.md): `despliegue/` trae Docker Compose con HTTPS
automático y gratis (Caddy). Sin Docker, `npm run start:seguro` arranca con los permisos de Node al mínimo.

Para publicarla en internet sirve cualquier plataforma que ejecute Node o Docker con un **disco persistente** montado en `DATA_DIR`
(Render, Railway, Fly.io, un VPS...). Pon delante HTTPS (estas plataformas lo incluyen) y haz copias de la carpeta de datos.

### Pruebas y publicación de versiones

```bash
npm install                            # solo para las pruebas (Playwright, pdf.js y pdf-lib locales)
npx playwright install chromium        # la primera vez
npm run check                          # sintaxis, importaciones entre módulos, lista del service worker y versión
npm run test:server                    # pruebas de la API
npm run test:e2e                       # pruebas de la app en un teléfono simulado (tests/e2e)
npm run release                        # versión nueva: sube CACHE de sw.js, regenera su lista de archivos y la versión
```

GitHub Actions (`.github/workflows/ci.yml`) ejecuta todo en cada subida.

### Modo local (sin servidor)

Basta con servir los archivos estáticos, por ejemplo con `python3 -m http.server 8080` o GitHub Pages
(*Settings → Pages → Deploy from a branch*, carpeta `/ (root)`). No abras el `index.html` directamente: los módulos ES necesitan HTTP.

Pulsa **“Cargar proyecto de ejemplo”** para explorarla con datos.

## Estructura

```
index.html              Punto de entrada
manifest.webmanifest    Configuración PWA
sw.js                   Service worker (uso sin conexión)
css/styles.css          Estilos (modo claro/oscuro, adaptable a móvil); css/model3d.css, los del visor 3D
js/app.js               Enrutador, estructura principal y arranque (modo local / equipo)
tutoriales/             Vídeos de ⚙ › Tutoriales, grabados con la app real (`npm run tutoriales`, necesita ffmpeg)
js/core/                Base común: datos (db), sincronización (sync), interfaz (ui, icons), aspecto, preferencias,
                        registro de errores y tutoriales
js/plans/               Planos: anotaciones y mediciones (markup), PDF nítido (hires), comparación, fotos, enlaces y
                        adjuntos en el plano, equipos y tableros, carpetas, búsqueda de texto, OCR, citas a otros planos,
                        exportar a PDF
js/media/               PDF → imagen (media), cámara, sello de fecha, anotar fotos, vídeos y firma
js/models3d/            Visor 3D, carga de formatos (FBX, IFC, GLB, OBJ), mediciones, calidad y modelos de ejemplo
js/backup/              Copias de seguridad (dispositivo y servidor) y compartir un proyecto
js/project/             Papelera, acciones del proyecto, partes, avisos de tareas y gráfico de avance
js/views/               Pantallas: inicio, panel, planos, visor, tareas, partes, equipo, ajustes, configuración…
vendor/                 Librerías externas copiadas de node_modules (npm run vendor): pdf.js, pdf-lib, three.js, web-ifc,
                        qrcode, tesseract.js
tests/e2e/              Pruebas de extremo a extremo con Playwright (teléfono y PC)
scripts/                check (comprobaciones), release (versión), vendor, android y proyecto de prueba
docs/historial.md       Historial numerado de todas las funcionalidades
server/app.js           API HTTP (cuentas, permisos, sincronización, archivos) y servidor de la app
server/store.js         Esquema y consultas SQLite
server/test/            Pruebas de la API (node --test)
Dockerfile              Imagen para desplegar el servidor
despliegue/             Docker Compose + Caddy (HTTPS automático) para publicarlo
docs/seguridad/         Controles, servidor seguro, incidentes y datos personales
```

### Cómo funciona la sincronización

Cada cambio local se guarda en IndexedDB junto con una entrada en una *bandeja de salida*. El cliente envía la bandeja a
`POST /api/sync` con un cursor por proyecto y recibe a cambio todo lo modificado por otras personas desde ese cursor.
El servidor comprueba el rol de cada cambio, guarda la versión más reciente de cada documento (en las tareas fusiona
comentarios e historial) y renumera tareas con número repetido. Los planos y fotos se suben aparte (`PUT /api/files/:id`) y
los demás dispositivos los descargan cuando los necesitan.

Los PDF se procesan con [pdf.js](https://mozilla.github.io/pdf.js/) 6.5.438, que va dentro de la app (`vendor/pdfjs`) y funciona sin conexión.

## Limitaciones actuales y próximos pasos

- Los correos (invitaciones, confirmar la cuenta, recuperar la contraseña) necesitan `SMTP_URL`; sin él se reparten los enlaces a mano.
- Ante ediciones simultáneas del mismo campo gana la última (salvo comentarios e historial, que se fusionan).

Siguientes fases previstas:

1. **Notificaciones** de asignación y vencimiento con la app cerrada (push).
2. **Presupuestos y horas** por tarea; diagrama de Gantt.
