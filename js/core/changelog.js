// Novedades por versión (nº 110). Cada cambio visible lleva un id estable: quien prueba la app marca «Funciona» o «No
// funciona» en ⚙ › Novedades y envía sus respuestas. La primera entrada debe ser la versión actual (`CACHE` de sw.js):
// `npm run check` lo comprueba, así que cada versión nueva añade aquí lo que cambió para el usuario.

export const CHANGES = [
  { v: 255, date: '2026-12-24', items: [
    { id: 'tut-home', text: 'Botón «Tutoriales» en la pantalla de inicio, debajo de los proyectos.' },
  ] },
  { v: 254, date: '2026-12-24', items: [
    { id: 'tut-videos', text: 'Tutoriales nuevos: en lugar de más de veinte guías de texto hay nueve vídeos de unos segundos, grabados con la propia app y con el dedo marcado en la pantalla. Están en ⚙ › Tutoriales.' },
    { id: 'tut-clip', text: 'Metrados y «Recortar resaltado» también enseñan su vídeo la primera vez que los usas.' },
  ] },
  { v: 253, date: '2026-12-24', items: [
    { id: 'backup-two', text: 'Copia de seguridad más simple: solo dos opciones. «En este dispositivo» (guardar, compartir y restaurar en un solo archivo) y «En el servidor», que está en proceso.' },
  ] },
  { v: 252, date: '2026-12-23', items: [
    { id: 'text-fits', text: 'Los textos largos ya no se salen de su tarjeta ni ensanchan la pantalla: «Fotos y cámara», Equipo, Tareas, tarjetas de proyecto, «Eliminar proyecto» y botones con frases.' },
  ] },
  { v: 251, date: '2026-12-23', items: [
    { id: 'zoom-no-flash', text: 'Al empezar a ampliar un plano ya no debería parpadear en blanco: mientras se prepara la imagen completa se sigue viendo el plano.' },
  ] },
  { v: 250, date: '2026-12-23', items: [
    { id: 'steady-name', text: 'Al pasar de plano, el nombre de abajo ya no parpadea ni se mueve: solo cambian las letras que son distintas. Las barras y los botones se quedan quietos.' },
  ] },
  { v: 249, date: '2026-12-23', items: [
    { id: 'smooth-swipe', text: 'Pasar de plano deslizando es más fluido: el plano sigue al dedo y termina de pasar con la misma velocidad, sin quedarse parado. Puedes pasar varios seguidos sin esperar o cogerlo en marcha.' },
    { id: 'swipe-neighbors', text: 'El plano que asoma al deslizar ya trae sus tareas, fotos y anotaciones, en vez de aparecer de golpe al llegar.' },
  ] },
  { v: 248, date: '2026-12-23', items: [
    { id: 'demo-torre', text: 'El proyecto de ejemplo ahora es la Torre Mirador, con su modelo 3D, un plano por piso y tareas en los planos. Se carga desde la pantalla de inicio.' },
    { id: 'model-sample-only-demo', text: 'El edificio 3D de ejemplo ya no se ofrece dentro de tus otros proyectos: solo está en el proyecto de ejemplo.' },
  ] },
  { v: 247, date: '2026-12-23', items: [
    { id: 'no-model-tasks', text: 'Se quitaron del 3D las tareas dentro del modelo, los planos por piso y el proyecto de prueba. Lo que ya habías creado no se borra: esas tareas siguen en la lista de Tareas.' },
  ] },
  { v: 246, date: '2026-12-23', items: [
    { id: 'demo-3d', text: 'Proyecto de prueba 3D: en la pantalla de inicio, «Crear proyecto de prueba 3D con sus planos» prepara el edificio de ejemplo, un plano por piso y cinco tareas.' },
    { id: 'model-to-plan', text: 'En ese proyecto, la tarea que creas en el modelo 3D aparece también en el plano de su piso, en el mismo punto. Desde su ficha pasas del plano al modelo y al revés.' },
  ] },
  { v: 245, date: '2026-12-22', items: [
    { id: 'model-tasks', text: 'Tareas en el modelo 3D: elige un ducto o un equipo y pulsa «Tarea», o toca un punto desde el botón del pin. Queda su número en ese sitio y, desde la ficha de la tarea, «Ver en el modelo» te lleva allí con la misma vista.' },
    { id: 'model-search', text: 'Buscar en el modelo 3D (botón de la lupa): por nombre, medida, piso o cualquier propiedad. Resalta lo encontrado y atenúa lo demás, o lo deja solo con «Aislar».' },
    { id: 'model-tree', text: 'El modelo por pisos, sistemas y tipos: abre la lupa sin escribir nada para ver un piso o un sistema completo.' },
  ] },
  { v: 244, date: '2026-12-22', items: [
    { id: 'restore-any', text: 'Pasar la copia a otro teléfono: «Importar» de la pantalla de inicio ya lee la copia en PDF (la de compartir por WhatsApp) y sus partes, elegidas todas juntas. También sirve si el archivo cambió de nombre o si otra app lo volvió a comprimir.' },
    { id: 'restore-messages', text: 'Si una copia no se puede restaurar, el mensaje dice qué pasa: archivo incompleto, qué parte falta, sin espacio o que no es una copia.' },
  ] },
  { v: 243, date: '2026-12-22', items: [
    { id: 'security-audit', text: 'Más seguridad al recibir proyectos y restaurar copias: si el archivo trae código escondido, la app lo limpia y no lo ejecuta. No cambia nada de tus datos.' },
    { id: 'print-form', text: 'Imprimir un parte: la ventana de impresión espera a que carguen las fotos. Si algo no se imprime bien, avísanos.' },
  ] },
  { v: 242, date: '2026-12-22', items: [
    { id: 'manual-scale', text: 'La app ya no lee sola la escala del plano: solo cuenta la que pones tú, la general en Ajustes del proyecto o la de cada plano. Las que había puesto la app dejan de usarse: si un plano sale «Sin escala», ponla y sus medidas vuelven a calcularse.' },
  ] },
  { v: 241, date: '2026-12-22', items: [
    { id: 'metrados-icon', text: 'Metrados tiene su propio icono, una wincha, en el plano y en el menú: ya no se confunde con la regla de medir.' },
  ] },
  { v: 240, date: '2026-12-22', items: [
    { id: 'metrados-beta', text: 'Metrados, función beta (en pruebas): botón de la regla en el plano para trazar el recorrido de cada partida y pintar lo ejecutado, y sección «Metrados» con los metros, el avance por semana y por mes y el Excel. Los recorridos que trazaste antes vuelven a verse. Comprueba los metros antes de usarlos en una valorización.' },
    { id: 'tap-through', text: 'Al tocar algo del plano que abre una ventana, ese mismo toque ya no pulsa por error el botón que aparece bajo el dedo. En metrados podía abrir «Pintar avance» solo o cerrar la ficha.' },
    { id: 'metrados-scale', text: 'Los metrados usan la escala general del proyecto: ya no hay que calibrar plano por plano. Si un plano no tiene escala, puedes ponerla desde la misma barra.' },
  ] },
  { v: 239, date: '2026-12-22', items: [
    { id: 'general-scale', text: 'Escala general para todos los planos: en Ajustes del proyecto › «Escala de los planos», elige un plano, traza una línea entre dos columnas y escribe cuánto mide. Vale para todos, también para los que subas después.' },
    { id: 'sheet-own-scale', text: 'Si un plano tiene otra escala, cámbiala en su menú ⋮ › «Escala del plano» o en el botón «Escala» de medir: solo le afecta a él. Si su cajetín dice otra distinta, la app te avisa.' },
  ] },
  { v: 238, date: '2026-12-22', items: [
    { id: 'plain-blue', text: 'Encabezados y botones principales en azul liso, sin la raya de color debajo, en Claro y en Oscuro y con las dos combinaciones de colores. En Oscuro, los botones principales pasan de celeste a azul.' },
  ] },
  { v: 237, date: '2026-12-21', items: [
    { id: 'fast-nav', text: 'La app responde al momento: al cambiar de pantalla o cerrar una ventana ya puedes tocar lo siguiente sin esperar (antes se perdían los toques durante un instante). Menús, ventanas y fichas abren y cierran más rápido.' },
    { id: 'rounder', text: 'Esquinas más redondeadas en tarjetas, botones, ventanas y menús, y tarjetas otra vez con el borde fino de antes.' },
  ] },
  { v: 236, date: '2026-12-21', items: [
    { id: 'card-hover-touch', text: 'En el teléfono, la tarjeta de un proyecto ya no se queda con el borde gris después de tocarla.' },
  ] },
  { v: 235, date: '2026-12-21', items: [
    { id: 'card-borders', text: 'Bordes más marcados y con el color del tema en todas las tarjetas: planos, carpetas, proyectos, Panel, tareas, equipos, personas, partes y Configuración. Azules en Claro; en Oscuro, dorados con «Marino y amarillo» y celestes con «Azul y celeste».' },
  ] },
  { v: 234, date: '2026-12-21', items: [
    { id: 'icon-colors-trial', text: '⚙ › Apariencia › Colores (a prueba): dos combinaciones con los colores del icono de PlanMark para probarlas y quedarte con una. «1 · Marino y amarillo» y «2 · Azul y celeste», cada una en Claro y en Oscuro. Se cambian al momento.' },
    { id: 'config-icons-color', text: 'Configuración: los iconos vuelven a tener color, uno por sección.' },
  ] },
  { v: 233, date: '2026-12-21', items: [
    { id: 'navy-silver', text: 'Aspecto nuevo en azul marino y plata: los encabezados de pantallas, menús y ventanas son azul marino con una línea plata, tanto en claro como en oscuro. El botón «+», las barras de avance y las cifras del Panel siguen los mismos colores. Los estados de las tareas y lo vencido conservan los suyos.' },
    { id: 'appearance-two', text: 'Vuelve ⚙ › Apariencia, ahora con solo dos opciones: Claro (fondo blanco) y Oscuro (fondo negro). Hasta que elijas una, la app usa la de tu dispositivo.' },
  ] },
  { v: 232, date: '2026-12-21', items: [
    { id: 'esc-3d-232', text: 'Visor 3D en PC: la tecla Esc y los atajos ya responden aunque se pulsen justo al cerrarse una ventana (por ejemplo, después de guardar una vista).' },
  ] },
  { v: 231, date: '2026-12-21', items: [
    { id: 'grafito-theme', text: 'Aspecto nuevo, más sobrio: blanco, negro y grises lisos, sin transparencias, degradados ni brillos, con esquinas más rectas. El color queda solo para los estados de las tareas y lo vencido.' },
    { id: 'follow-system', text: 'Claro u oscuro según tu teléfono o PC, sin nada que elegir: desaparecen los seis temas y «Apariencia y temas» de la Configuración.' },
    { id: 'grafito-details', text: 'Iconos de línea en lugar de emojis, el resumen del Panel en una sola franja, la lista de tareas en un solo bloque, el menú lateral pegado al borde y las iniciales de las personas en gris (ya no se elige un color por persona).' },
  ] },
  { v: 230, date: '2026-12-21', items: [
    { id: 'backup-share-parts', text: 'Copia de seguridad › «Compartir copia…»: arreglado el error «Permission denied». Chrome no deja compartir más de 50 MB de una vez, así que una copia mayor se envía en varias partes: se abre una ventana con un botón por parte («Enviar parte 1 de 3»…) que se marca al enviarla. Para restaurarla, elige todas las partes juntas en «Restaurar desde archivos» (si falta alguna, te dice cuál). También puedes descargarla en un solo .zip y adjuntarla en WhatsApp con 📎 › Documento.' },
    { id: 'share-project-big', text: 'Compartir proyecto: si el proyecto pesa más de 50 MB, se guarda en Descargas y se explica cómo enviarlo, en lugar de fallar.' },
  ] },
  { v: 228, date: '2026-12-21', items: [
    { id: 'backup-single-file', text: 'Copia de seguridad › «En un solo archivo»: toda la app (proyectos, planos, fotos y ajustes) en un archivo, como antes. «Compartir copia…» abre el menú del teléfono para enviarla por WhatsApp, correo o Drive; «Descargar copia (.zip)» la guarda en Descargas.' },
    { id: 'backup-in-pdf', text: 'Para que WhatsApp la acepte, la copia compartida va dentro de un PDF (Chrome no deja compartir archivos .zip). Al abrirlo se ve una página que explica cómo restaurarla, y se restaura con «Restaurar desde archivos» eligiendo ese mismo PDF.' },
    { id: 'share-project-pdf', text: 'Compartir proyecto: ahora sí abre el menú para enviarlo por WhatsApp (antes Chrome lo descargaba porque era un .zip). «Recibir un proyecto» acepta el PDF recibido, y la app instalada aparece al compartir un PDF.' },
  ] },
  { v: 227, date: '2026-12-19', items: [
    { id: 'plan-scale-auto', text: 'Planos: la app lee la escala escrita en el plano («ESCALA: 1:50», «ESC. 1/100») y, si el plano aún no tiene escala, la aplica sola al abrirlo para que puedas medir enseguida. Prefiere la del cajetín a la de los detalles, y te avisa con un botón «Cambiar».' },
    { id: 'plan-scale-pick', text: 'Escala del plano: la ventana muestra las escalas escritas en el plano para elegirlas con un toque. Si el plano dice «S/E» o «Indicadas», o tiene varias escalas sin una clara, no se aplica ninguna sola. Si quitas la escala a mano, no se vuelve a poner.' },
  ] },
  { v: 226, date: '2026-12-19', items: [
    { id: 'equip-status-dropdown', text: 'Equipos y Tableros: los estados pasan a un desplegable, como el de Carpeta. Cada estado conserva su color, con su número, su porcentaje y una barrita de avance; el botón muestra el estado elegido con su color. «Sin ubicar» sigue como botón aparte.' },
    { id: 'dropdown-no-scroll', text: 'Equipos: abrir el desplegable de Carpeta o de Estado ya no desplaza la página en el PC.' },
  ] },
  { v: 225, date: '2026-12-19', items: [
    { id: 'no-webgl-225', text: 'Modelos 3D: si el navegador no puede mostrar gráficos 3D (por ejemplo, Edge o Chrome en PC con la aceleración de gráficos desactivada), el visor lo vuelve a intentar con ajustes más ligeros y, si aun así no puede, te dice cómo activarla en lugar de quedarse cargando y guardar un error.' },
  ] },
  { v: 224, date: '2026-12-19', items: [
    { id: 'themes-six', text: 'Seis temas nuevos en ⚙ › Apariencia: Laguna, Aurora, Señal, Terracota, Lavanda y Cobre, cada uno con versión clara y oscura (con «Como el sistema» cambia sola con el teléfono). Laguna, verde azulado, es el tema por defecto; los temas anteriores pasan a Laguna. En todos los temas el texto sobre el color principal se lee bien: en los oscuros va en tono oscuro sobre colores claros.' },
    { id: 'palette-preview-removed', text: 'Se quitó la prueba de paletas (el botón redondo de abajo a la derecha con Obsidian, Nordic y Emerald).' },
  ] },
  { v: 223, date: '2026-12-19', items: [
    { id: 'palette-preview', text: 'Prueba de paletas (temporal): abajo a la derecha hay un botón redondo pequeño; al tocarlo aparecen Original, Obsidian, Nordic y Emerald para comparar tres combinaciones de colores nuevas con el diseño de siempre. Se recuerda al recargar y «Original» lo deja todo como estaba. Se quitará cuando elijas.' },
  ] },
  { v: 222, date: '2026-12-18', items: [
    { id: 'server-many-users-222', text: 'Servidor preparado para obras con mucha gente (para cuando se publique): el límite de peticiones ahora es por persona y no por conexión (en una obra cientos de teléfonos salen a internet por la misma red del operador o de la wifi, y antes los siguientes quedaban frenados); entrar con la contraseña correcta ya no gasta intentos de esa red; y si a primera hora entran miles a la vez, el servidor los atiende por turnos y avisa «inténtalo en unos segundos» en lugar de quedarse colgado. En la app no cambia nada de lo que ves.' },
  ] },
  { v: 221, date: '2026-12-18', items: [
    { id: 'photo-dots-above', text: 'Visor de fotos del plano: los puntitos que indican cuántas fotos hay ahora van encima de los botones de abajo. En pantallas estrechas y con varias fotos quedaban tapados por «Añadir» y por el zoom.' },
  ] },
  { v: 220, date: '2026-12-16', items: [
    { id: 'excel-protocols-removed', text: 'Se quitó «Importar formato Excel» de Partes › Plantillas (protocolos desde Excel). Las plantillas y partes que hubieras creado con él no se borran: quedan como plantillas normales.' },
  ] },
  { v: 219, date: '2026-12-16', items: [
    { id: 'excel-protocols', text: 'Protocolos desde tu Excel (Partes › Plantillas › «Importar formato Excel»): sube tu formato tal cual y la app encuentra los datos a llenar (casillas, SI / NO / N/A, opciones con casilla, tablas, comentarios y firmas). Revísalo una vez (con «Ver en la hoja» ves dónde va cada dato y puedes añadir los que falten), llénalo en el móvil y pulsa «Descargar Excel»: sale el mismo archivo, con su logo y formato, con todo escrito.' },
  ] },
  { v: 218, date: '2026-12-16', items: [
    { id: 'photo-report', text: 'Informe fotográfico en PDF o Word (Tareas › Informe): elige el formato, qué fotos incluir (de las tareas de la lista y las colocadas en los planos) y de qué fechas. Cada foto sale con sus anotaciones, la fecha y hora y un recorte del plano con la marca de dónde se tomó; también van los datos de la tarea, su lista de verificación y los comentarios. El de Word se puede editar antes de enviarlo.' },
    { id: 'voice-notes', text: 'Notas de voz en las tareas: toca el micrófono junto a «Enviar» en los comentarios, habla y pulsa «Enviar» (la papelera la descarta). Se escuchan en la propia tarea y se sincronizan y guardan en las copias como las fotos.' },
  ] },
  { v: 217, date: '2026-12-16', items: [
    { id: 'server-hardening-217', text: 'Servidor más seguro para cuando se publique: las sesiones se guardan cifradas (una copia robada de la base de datos no sirve para entrar) y la base de datos se copia sola cada día. En la app no cambia nada de lo que ves.' },
  ] },
  { v: 216, date: '2026-12-16', items: [
    { id: 'backup-auto', text: 'Copias de seguridad automáticas: ya no se pregunta cada día. La del dispositivo se guarda sola una vez al día (a partir de la hora elegida, o al abrir la app si ya pasó) y la de la nube cada 2 horas mientras usas la app.' },
    { id: 'backup-incremental', text: 'Copias acumulativas: la primera guarda todo y las siguientes solo lo que cambió; si no cambió nada, no se guarda nada. En Descargas verás una copia completa y después archivos pequeños «PlanMark-cambios-…zip»: guárdalos todos y, para restaurar, elígelos juntos. En PC, con una carpeta elegida, la copia se mantiene al día dentro de ella.' },
  ] },
  { v: 215, date: '2026-12-16', items: [
    { id: 'cloud-backup', text: 'Nueva copia de seguridad en la nube (⚙ › Copia de seguridad › En la nube): se guarda en el servidor de PlanMark con tu cuenta, solo sube los archivos nuevos y conserva tus últimas 10 copias para recuperarlas en otro teléfono. Se activará cuando el servidor esté publicado.' },
    { id: 'audit-215', text: 'Auditoría interna para muchos usuarios a la vez: el servidor ya no se bloquea con muchos inicios de sesión, las subidas cortadas por mala señal no dejan restos, y la sincronización baja los proyectos grandes por partes y espera más si el servidor está saturado.' },
  ] },
  { v: 214, date: '2026-12-06', items: [
    { id: 'version-chip-text', text: 'La etiqueta de versión del plano (abajo a la derecha) ahora dice «V1 - Subido: 01 dic 2026».' },
  ] },
  { v: 213, date: '2026-12-06', items: [
    { id: 'sheet-nav-buttons', text: 'En PC, botones ‹ › a los lados del nombre del plano (abajo) para pasar al plano anterior o siguiente del proyecto (también con las flechas ← → del teclado). En el móvil se sigue deslizando con el dedo.' },
  ] },
  { v: 212, date: '2026-12-06', items: [
    { id: 'pdf-sharp-fix', text: 'Arreglado: con muchos planos, al ampliar un plano PDF podía dejar de verse nítido y salir «Algo ha fallado» (la búsqueda de texto en segundo plano cerraba el PDF que estabas viendo).' },
  ] },
  { v: 211, date: '2026-12-05', items: [
    { id: 'equip-split', text: 'Mantenimiento interno de Equipos y Tableros (el código se ordenó en partes). Todo debería funcionar igual: lista, ficha, fotos, Excel, estados y etiquetas en el plano. Si notas algo raro, márcalo aquí.' },
  ] },
  { v: 210, date: '2026-12-05', items: [
    { id: 'audit-210', text: 'Mantenimiento interno: se quitaron restos de funciones anteriores (lectura automática de equipos y metrados) y se ordenó la documentación. No cambia nada de lo que ves; si algo dejó de funcionar, márcalo aquí.' },
  ] },
  { v: 209, date: '2026-12-05', items: [
    { id: 'metrados-removed', text: 'Se quitó «Metrados» (la sección del menú y la regla del plano) porque no funcionaba bien. Los recorridos que hubieras trazado no se borran: quedan guardados sin mostrarse.' },
  ] },
  { v: 208, date: '2026-12-05', items: [
    { id: 'models-no-limit', text: 'Modelos 3D sin límite de peso (antes, 400 MB). Solo se avisa si el archivo no cabe en el espacio libre del dispositivo.' },
  ] },
  { v: 207, date: '2026-12-05', items: [
    { id: 'metrados-plan', text: 'Metrados en el plano: botón de la regla › «Nueva partida…» (p. ej. «Ducto de impulsión») y traza su recorrido tramo a tramo; los metros salen de la escala del plano.' },
    { id: 'metrados-paint', text: 'Avance pintado: regla › «Pintar avance» y pasa el dedo (o el ratón) por lo ejecutado; un toque marca el tramo entero. «Quitar avance» por si se marcó de más, y ↶ deshace.' },
    { id: 'metrados-section', text: 'Nueva sección «Metrados» en el menú: proyectado, ejecutado, % y saldo por partida, avance por semana o por mes y por plano, y Excel con todo el detalle.' },
  ] },
  { v: 206, date: '2026-12-05', items: [
    { id: 'boards-section', text: 'Tableros aparte de los equipos: nueva sección «Tableros» en el menú, con la misma lista, ficha, estados, fotos, Excel y descarga de fotos que Equipos, pero sin mezclarse. Los tableros que ya tenías pasan solos a esta sección.' },
    { id: 'boards-plan', text: 'En el plano, «+ Agregar» tiene un apartado «Tableros»; su etiqueta es cuadrada (la de los equipos, redondeada) y en 👁 hay un interruptor para cada uno.' },
  ] },
  { v: 205, date: '2026-12-05', items: [
    { id: 'pv-top-buttons', text: 'Visor de fotos del plano: botones «Descargar» y «Anotar» arriba a la derecha. Si la foto tiene anotaciones, al descargar eliges «Con anotaciones» u «Original».' },
  ] },
  { v: 204, date: '2026-12-05', items: [
    { id: 'select-menus', text: 'Los desplegables (categoría, carpeta, responsable…) se abren con un menú con el diseño de la app, no con la ventana gris del sistema.' },
    { id: 'pv-add-btn', text: 'Visor de fotos del plano: botón «Añadir» junto al ⋮ para sumar fotos o vídeos a ese punto.' },
    { id: 'photo-no-caption', text: 'Fotos en el plano: tras hacer las fotos (o pulsar Atrás en la cámara) se vuelve directamente al plano con el punto guardado, sin la ventana de descripción. La descripción se añade después desde el ⋮ del visor.' },
  ] },
  { v: 203, date: '2026-12-05', items: [
    { id: 'equip-xlsx-status-cols', text: 'Equipos › Excel: además de «Estado», una columna por cada estado con «Sí» o «No», para filtrar fácilmente (p. ej. probados sin liberar).' },
  ] },
  { v: 202, date: '2026-12-05', items: [
    { id: 'equip-multi-status', text: 'Equipos: en la ficha cada estado se marca por separado (p. ej. «Probado» sin «Liberado», o «Comisionado» con un pendiente de calidad). Los filtros cuentan cada estado marcado, la fila muestra todos y la etiqueta del plano toma el color del último. «Pendiente» quita todas las marcas.' },
  ] },
  { v: 201, date: '2026-12-05', items: [
    { id: 'equip-status-pct-paren', text: 'Equipos: el porcentaje de cada botón de estado sale entre paréntesis, p. ej. «Pendiente 111 (74 %)».' },
  ] },
  { v: 200, date: '2026-12-05', items: [
    { id: 'equip-status-pct', text: 'Equipos: cada botón de estado (y «Sin ubicar») muestra en pequeño el porcentaje de elementos del proyecto o de la carpeta elegida.' },
  ] },
  { v: 199, date: '2026-12-04', items: [
    { id: 'equip-status-color', text: 'Equipos: la etiqueta de cada equipo en el plano tiene el color de su estado (gris Pendiente, azul Instalado…).' },
    { id: 'equip-statuses', text: 'Equipos › Estados: cambia el nombre y el color de los estados, añade nuevos, ordénalos o quítalos; valen para todos los equipos y sus etiquetas.' },
  ] },
  { v: 198, date: '2026-12-04', items: [
    { id: 'equip-photo-swipe', text: 'Equipos: en las fotos de un equipo se pasa a la siguiente o la anterior deslizando, con las flechas ‹ › o, en PC, con ← →.' },
  ] },
  { v: 197, date: '2026-12-04', items: [
    { id: 'equip-unplaced', text: 'Equipos: los elementos sin ningún punto en un plano muestran el aviso «Sin ubicar en el plano», con el filtro «Sin ubicar» y un botón «Ubicar» para elegir el plano y tocar dónde está.' },
  ] },
  { v: 196, date: '2026-12-03', items: [
    { id: 'equip-move', text: 'Equipos en el plano: mantén pulsada la etiqueta (clic derecho en PC) para ver la ficha, moverlo a otro punto o quitarlo de ese plano, con «Deshacer».' },
  ] },
  { v: 195, date: '2026-12-03', items: [
    { id: 'double-tap-anim', text: 'Doble toque en el plano: la animación para volver a verlo entero ahora es suave y el plano se ve completo mientras se aleja.' },
  ] },
  { v: 194, date: '2026-12-03', items: [
    { id: 'double-tap-fit', text: 'Visor de planos: un doble toque (doble clic en PC) vuelve a mostrar el plano entero, listo para deslizar al siguiente.' },
  ] },
  { v: 193, date: '2026-12-03', items: [
    { id: 'clip-help', text: 'Recortar resaltado: botón «Tutorial» junto a «Dejar solo dentro» para volver a ver cómo funciona cuando quieras.' },
  ] },
  {
    v: 192, date: '2026-12-03', items: [
      { id: '192-recortar-ejemplo-animado', text: 'Recortar resaltado: el tutorial muestra un pequeño ejemplo animado, paso a paso, de cómo recortar lo que sobra de un resaltado.' },
    ],
  },
  {
    v: 191, date: '2026-12-03', items: [
      { id: '191-subir-planos-sencillo', text: 'Subir planos: ventana más sencilla. Los planos se suben a la carpeta desde la que los subes (solo se indica cuál) y el reconocimiento de texto dibujado (OCR) se aplica siempre, sin casilla.' },
      { id: '191-recortar-en-dibujo', text: 'Anotar: «Recortar resaltado» ya no es un botón suelto; está en el desplegable del lápiz, rotulador y resaltar zona. La primera vez explica cómo funciona y avisa de que es experimental.' },
    ],
  },
  {
    v: 190, date: '2026-12-03', items: [
      { id: '190-agregar-plano-carpeta-vacia', text: 'Planos: cada carpeta vacía tiene un botón «Agregar plano» que sube los planos directamente a esa carpeta.' },
      { id: '190-ventanas-opacas', text: 'Menús y ventanas ya no son transparentes: fondo sólido y el fondo de detrás algo más oscuro.' },
      { id: '190-toques-que-atraviesan', text: 'Un toque que cierra un menú o una ventana (o un doble toque en «Guardar») ya no pulsa también lo que hay debajo.' },
    ],
  },
  {
    v: 189, date: '2026-12-03', items: [
      { id: '189-subir-sin-aviso-fugaz', text: 'Subir planos: ya no aparece y desaparece el aviso «Si este PDF tiene varios planos». Solo se pregunta si separar o mantener junto cuando el PDF tiene de verdad varias páginas.' },
    ],
  },
  {
    v: 188, date: '2026-12-03', items: [
      { id: '188-sin-espacio-tras-punto', text: 'Equipos: al escribir el nombre o código (p. ej. UI-2.12), el espacio que el teclado pone solo después del punto (o de «/» y «-») se quita al momento.' },
    ],
  },
  {
    v: 187, date: '2026-12-03', items: [
      { id: '187-separar-carpetas', text: 'Equipos: un elemento con el mismo nombre en otra carpeta (p. ej. UMA-01 de la Estación 02 y de la Estación 03) ya nunca se mezcla. Si alguno había quedado marcado en planos de dos carpetas, se separa solo: cada carpeta con el suyo (el nuevo empieza en Pendiente, sin notas ni fotos).' },
      { id: '187-lista-por-carpeta', text: 'Lista de Equipos: en «Todo el proyecto», cada grupo lleva su carpeta (Equipos · Estación 02 › Ventilación…), así se distingue enseguida de qué estación es cada uno.' },
      { id: '187-ubicar-misma-carpeta', text: '«Ubicar en un plano» solo ofrece los planos de la carpeta del elemento, y en cada plano solo salen los elementos de su carpeta. «Añadir» desde la lista pregunta en qué carpeta va.' },
      { id: '187-aviso-repetido', text: 'Si en el plano agregas un nombre que ya existe en esa misma carpeta, la app avisa antes de juntarlos: «Ubicar aquí» si es el mismo, o cámbiale el nombre si es otro.' },
    ],
  },
  {
    v: 186, date: '2026-12-03', items: [
      { id: '186-agregar-en-plano', text: 'Visor de planos: botón «＋» (Agregar) en la barra de herramientas. Elige Equipo, Tablero u otra categoría, toca el punto del plano y escribe su nombre (p. ej. UMA-01 o TG-1). Queda marcado en el plano y en la lista de Equipos.' },
      { id: '186-categorias', text: 'Categorías propias: en el mismo menú «＋», «Nueva categoría…» (p. ej. Válvula, Sensor). En Equipos › Categorías puedes añadir o quitar las del menú. En la ficha de cada elemento puedes cambiar su nombre y su categoría.' },
      { id: '186-sin-lectura-automatica', text: 'Equipos ya no se leen solos del texto de los planos (ni con OCR): la lista solo tiene lo que agregas tú. Lo que ya habías marcado (estado, notas, fotos, ubicación) se conserva. La búsqueda de texto en los planos sigue igual.' },
      { id: '186-por-carpeta-categoria', text: 'La lista de Equipos se agrupa por categoría (Equipos, Tableros…) y cada carpeta de planos tiene los suyos: el mismo nombre en dos estaciones son dos elementos distintos. El Excel y el .zip de fotos llevan también la categoría.' },
    ],
  },
  {
    v: 185, date: '2026-12-03', items: [
      { id: '185-sin-puntitos', text: 'Visor de planos: se quitaron los puntitos que salían encima del nombre del plano. Para pasar de plano sigue valiendo deslizar con el dedo (o ← → en PC).' },
    ],
  },
  {
    v: 184, date: '2026-12-03', items: [
      { id: '184-deslizar-todo-proyecto', text: 'Visor de planos: al deslizar (o con ← → en PC) ya pasas por todos los planos del proyecto, no solo los de la carpeta. El orden es el de la lista de Planos: carpeta por carpeta (primero sus subcarpetas) y al final los planos sin carpeta. Los puntitos y el aviso del final cuentan todo el proyecto.' },
    ],
  },
  {
    v: 183, date: '2026-12-03', items: [
      { id: '183-equipos-foto-descargar', text: 'Equipos: al abrir una foto de un equipo, botón «Descargar» para guardarla en el teléfono o el PC. Si la foto tiene anotaciones, puedes descargarla «Con anotaciones» (dibujadas encima) o la «Original».' },
      { id: '183-equipos-foto-anotar', text: 'Equipos: botón «Anotar foto» en el visor de fotos del equipo, con las mismas herramientas que en las tareas (lápiz, flechas, formas, texto, colores…).' },
      { id: '183-fotos-centradas', text: 'Los visores de fotos (tareas, partes, equipos) ya muestran la foto centrada desde el principio; antes, al abrirse con la animación, podía quedar algo desplazada.' },
    ],
  },
  {
    v: 182, date: '2026-12-03', items: [
      { id: '182-memoria-uso-largo', text: 'La app ya no se vuelve lenta tras horas de uso haciendo fotos: cada plano, cámara o visor de fotos que abrías se quedaba en la memoria del teléfono al cerrarlo (con sus fotos en alta resolución). Ahora se libera al salir.' },
      { id: '182-miniaturas-fotos', text: 'Las fotos en calidad original se muestran en la ficha de la tarea, los partes, los equipos y la papelera con una miniatura ligera: abren más rápido. Al tocarlas se ve la foto entera, igual que antes.' },
      { id: '182-sin-cobertura', text: 'Con mala cobertura, la app ya no deja peticiones esperando a la red para siempre: tras 20 s sin respuesta se usa lo guardado en el teléfono.' },
    ],
  },
  {
    v: 181, date: '2026-12-03', items: [
      { id: '181-prefijos-limpiar-todo', text: 'Equipos › Tipos: botón «Limpiar todo» (abajo a la izquierda) para vaciar la lista de prefijos y añadir solo los tuyos. Justo después puedes pulsar «Deshacer»; «Volver a los de siempre» trae otra vez la lista de serie.' },
    ],
  },
  {
    v: 180, date: '2026-12-02', items: [
      { id: '180-equipos-botones-claros', text: 'Equipos: los botones dicen ahora lo que hacen: «Buscar con OCR» (antes «OCR») y «Descargar fotos» (antes «Fotos»).' },
    ],
  },
  {
    v: 179, date: '2026-12-02', items: [
      { id: '179-fotos-equipos-zip', text: 'Equipos: botón «Fotos» para descargar en un .zip las fotos y vídeos de los equipos, ordenados en carpetas: carpeta › subcarpeta › equipo (p. ej. «Estación 03/Ventilación/UMA-01/UMA-01_01.jpg»). Con una carpeta elegida, solo las de esa carpeta. Los equipos añadidos a mano sin plano van en «Sin carpeta».' },
    ],
  },
  {
    v: 178, date: '2026-12-02', items: [
      { id: '178-equipos-estado-por-carpeta', text: 'Equipos: el estado, las notas y las fotos que marcaste antes de la versión 177 ya no se repiten en otras carpetas con los mismos nombres (p. ej. la Estación 02 ya no sale «Instalado» por lo marcado en la Estación 03). Cada dato queda solo en la carpeta donde lo marcaste: la del plano donde ubicaste el equipo o, si no, la que ya estaba subida entonces. En las demás carpetas el equipo empieza en «Pendiente».' },
    ],
  },
  {
    v: 177, date: '2026-12-02', items: [
      { id: '177-equipos-por-carpeta', text: 'Equipos: un mismo código en planos de carpetas distintas (p. ej. VE-SAN1 en la Estación 02 y en la Estación 03) son ahora equipos distintos, cada uno con su estado, notas y fotos. Cada fila y cada ficha dicen su carpeta. Los que ya tenían un estado lo conservan; al cambiar uno, los de las otras carpetas ya no cambian.' },
      { id: '177-equipos-ocr-arriba', text: 'Equipos: el botón «OCR» (reconocer el texto dibujado de los planos) está arriba, junto a Tipos, Excel y Añadir.' },
      { id: '177-actualizar-sin-cortar', text: 'Al subir planos ya no aparece un momento la versión anterior de la app ni se corta la subida: si llega una versión nueva, la app espera a que terminen las subidas, el OCR o las copias para actualizarse.' },
    ],
  },
  {
    v: 176, date: '2026-12-02', items: [
      { id: '176-excel-subcarpetas', text: 'Excel de Equipos: la carpeta y las subcarpetas van en columnas separadas («Carpeta», «Subcarpeta», «Subcarpeta 2»…), así se puede filtrar y ordenar por cada una. La hoja «Por carpeta» también.' },
    ],
  },
  {
    v: 175, date: '2026-12-02', items: [
      { id: '175-equipos-desplegable-carpetas', text: 'Equipos: las pestañas de carpetas se cambian por un desplegable «Carpeta» con todas las carpetas y subcarpetas del proyecto (con sangría y el número de equipos de cada una). Elegir una carpeta muestra también los equipos de sus subcarpetas; «Todo el proyecto» vuelve a la lista general.' },
    ],
  },
  {
    v: 174, date: '2026-12-02', items: [
      { id: '174-equipos-carpetas', text: 'Equipos: arriba hay pestañas «Todo el proyecto» y una por cada carpeta principal de Planos (las subcarpetas cuentan en su carpeta principal). Cada pestaña muestra solo sus equipos, con sus estados y su búsqueda; la app recuerda la elegida.' },
      { id: '174-equipos-excel-carpeta', text: 'Equipos › Excel descarga lo que se ve: la carpeta elegida o todo el proyecto. La lista general trae una columna «Carpeta» y una hoja «Por carpeta» con los estados de cada una.' },
    ],
  },
  {
    v: 173, date: '2026-12-02', items: [
      { id: '173-pasar-plano-250', text: 'Visor de planos: la animación al pasar de un plano a otro dura siempre 0,25 s, deslices rápido o despacio (también con las flechas del teclado y los puntitos).' },
    ],
  },
  {
    v: 172, date: '2026-12-02', items: [
      { id: '172-pasar-plano-rapido', text: 'Visor de planos: pasar de un plano a otro deslizando es más rápido. La animación es más corta y frena antes, el plano nuevo se abre sin volver a leer todo el proyecto y sus tareas aparecen a la vez que el plano.' },
    ],
  },
  {
    v: 171, date: '2026-12-02', items: [
      { id: '171-sin-destello-planos', text: 'Visor de planos: al pasar de un plano a otro deslizando ya no hay un destello blanco. El plano nuevo sale ajustado a la pantalla desde el primer momento (antes se veía un instante a tamaño real mientras cargaba).' },
    ],
  },
  {
    v: 170, date: '2026-12-02', items: [
      { id: '170-puntitos-planos', text: 'Visor de planos: encima del nombre del plano salen unos puntitos, uno por cada plano de la carpeta, con el actual marcado. Cambian al pasar de plano y, al tocar uno, se abre ese plano.' },
      { id: '170-deslizar-fluido', text: 'Deslizar entre planos es ahora fluido: el plano sigue al dedo y el siguiente asoma al lado; al soltar termina de pasar (o vuelve a su sitio si el gesto fue corto), sin parpadeos.' },
    ],
  },
  {
    v: 169, date: '2026-12-02', items: [
      { id: '169-equipos-excel', text: 'Equipos: el botón «Excel» descarga la lista en un archivo .xlsx (antes CSV) con dos hojas: «Equipos» (código, tipo, estado, descripción, notas, planos, fotos, fecha y quién lo actualizó) y «Resumen» (cuántos equipos de cada tipo hay en cada estado). Abre directamente en Excel, Google Sheets o WPS, con la cabecera fija y filtros.' },
    ],
  },
  {
    v: 168, date: '2026-12-02', items: [
      { id: '168-boton-dos-lineas', text: 'Ventanas: los botones con texto largo, como «Eliminar definitivamente», ya no se salen de su borde; el texto pasa a dos líneas. Además, los botones de borrar de las confirmaciones vuelven a ser rojos.' },
    ],
  },
  {
    v: 167, date: '2026-12-01', items: [
      { id: '167-volver-ficha-equipo', text: 'Equipos: si desde la ficha de un equipo abres uno de sus planos, al volver atrás (con el botón del teléfono o la flecha ← del plano) regresas a la misma ficha, no a la lista de planos.' },
    ],
  },
  {
    v: 166, date: '2026-12-01', items: [
      { id: '166-codigo-espacios', text: 'Equipos › Añadir: ya se aceptan códigos con espacios junto a los puntos, guiones o barras, como «UI-2. 04/1» (se guarda como UI-2.04/1).' },
      { id: '166-ubicar-equipo', text: 'Equipos: en la ficha de cada equipo, «Ubicar en un plano» te deja elegir el plano y tocar el punto donde está. Sale una etiqueta verde en el plano que abre su ficha, y desde la ficha puedes ir a ese punto o quitar la ubicación (✕).' },
    ],
  },
  {
    v: 165, date: '2026-12-01', items: [
      { id: '165-deslizar-planos', text: 'Visor de planos: desliza el dedo a izquierda o derecha (con el plano sin ampliar) para pasar al plano siguiente o anterior de la misma carpeta. En PC, con las flechas ← → del teclado. Atrás te devuelve a la lista de planos.' },
      { id: '165-sin-cajetin', text: 'Subir planos: ya no aparece la ventana para renombrar los planos con lo leído del cajetín. Cada plano se queda con su nombre.' },
    ],
  },
  {
    v: 164, date: '2026-12-01', items: [
      { id: '164-tocar-enfocar', text: 'Cámara: toca la imagen para enfocar en ese punto (sale un cuadro amarillo). La cámara también ajusta la luz a ese punto y se queda enfocada ahí hasta que toques otro sitio. En PC, haz clic en la imagen.' },
      { id: '164-deslizar-modo', text: 'Cámara: deslizar el dedo a izquierda o derecha sobre la imagen ya cambia entre Foto y Vídeo (antes no respondía).' },
    ],
  },
  {
    v: 163, date: '2026-12-01', items: [
      { id: '163-quitar-lectura', text: 'Equipos: en la ficha de un equipo encontrado en los planos hay «Quitar de la lista (lectura equivocada)», para los códigos que el OCR leyó mal. Desaparece de la lista y del plano, y no vuelve aunque se reconozca el plano otra vez.' },
      { id: '163-recuperar-lectura', text: 'Equipos: al final de la lista, «Lecturas descartadas» muestra lo que quitaste y permite recuperarlo.' },
    ],
  },
  {
    v: 162, date: '2026-12-01', items: [
      { id: '162-mover-plano', text: 'Planos: el botón ⋮ de cada plano o documento abre un menú con «Mover a otra carpeta» (deja de estar en su carpeta y pasa a la nueva, con «Deshacer») y «Copiar a otra carpeta».' },
      { id: '162-copiar-plano', text: 'Planos › Copiar a otra carpeta: el original se queda donde está y aparece una copia en la carpeta elegida, con sus anotaciones y mediciones si quieres. La copia no ocupa espacio extra y borrarla no afecta al original.' },
    ],
  },
  {
    v: 161, date: '2026-12-01', items: [
      { id: '161-equipos-en-vivo', text: 'Equipos: mientras el OCR trabaja, la lista se va completando sola con los equipos que encuentra (cada pocos segundos, sin esperar a que termine el plano). Los nuevos se marcan un momento.' },
      { id: '161-corregir-nombre', text: 'Equipos: en la ficha de cada equipo se puede corregir su nombre si el OCR lo leyó mal. Si lo cambias al nombre de otro equipo de la lista, se juntan en uno. «Volver al leído» lo deshace.' },
    ],
  },
  {
    v: 160, date: '2026-12-01', items: [
      { id: '160-ocr-codigos-sin-cifras', text: 'OCR: ya no se descartan los rótulos de equipos sin número, como «VI-OCU» o «VE-PCI» (se tiraban como si fueran rayas del dibujo). Para que salgan en Equipos, vuelve a reconocer tus planos: Equipos › «Reconocer texto (OCR)» › «Volver a reconocer todos los planos PDF».' },
    ],
  },
  {
    v: 159, date: '2026-12-01', items: [
      { id: '159-ocr-codigos', text: 'Equipos: se reconocen mejor los códigos que lee el OCR, aunque tengan un espacio antes del número («VE-PCI 01»), el cero leído como letra O («VE-PCI-O2») o el número separado del código. Antes todos quedaban juntos en un solo «VE-PCI».' },
    ],
  },
  {
    v: 158, date: '2026-12-01', items: [
      { id: '158-codigos-letras', text: 'Equipos: se reconocen en los planos los códigos sin número, solo con letras tras el guion, como «VI-OCU» o «VE-SAN» (antes solo los que tenían número, como «VE-SAN2»).' },
      { id: '158-anadir-letras', text: 'Equipos › Añadir: ya se puede añadir a mano un equipo con un nombre solo de letras («VI-OFI», «CHILLER»…).' },
    ],
  },
  {
    v: 157, date: '2026-12-01', items: [
      { id: '157-ocr-repetir', text: 'Equipos › «Reconocer texto (OCR)»: si todos los planos ya pasaron por el OCR, ahora se puede «Volver a reconocer todos los planos PDF» (antes solo decía que ya estaba hecho).' },
      { id: '157-ocr-vacio', text: 'Si el OCR no encuentra ningún texto legible en un plano, lo avisa y ese plano no queda marcado como reconocido, así se puede intentar otra vez.' },
    ],
  },
  {
    v: 156, date: '2026-12-01', items: [
      { id: '156-ocr-vista-previa', text: 'El reconocimiento de texto dibujado (OCR) funciona también en la vista previa de Claude en el PC (antes avisaba de que el lector no estaba disponible ahí). La primera vez descarga el idioma español (2 MB).' },
    ],
  },
  {
    v: 155, date: '2026-12-01', items: [
      { id: '155-prefijo-encuentra', text: 'Equipos › Tipos: al añadir un prefijo te dice cuántos equipos encuentra ya en los planos («3 equipos encontrados»). Usa el texto que la app guardó al leer los planos (también el del OCR), así que no hay que volver a escanearlos; la lista se actualiza al cerrar la ventana.' },
    ],
  },
  {
    v: 154, date: '2026-12-01', items: [
      { id: '154-tipos-se-guardan', text: 'Equipos › Tipos: cada prefijo es una etiqueta que se quita con ✕ y se añade escribiéndolo y pulsando «Añadir» (o Intro). Se guarda al momento, sin depender de «Guardar» (en el teléfono ese toque podía perderse al cerrarse el teclado).' },
      { id: '154-tipos-nuevos', text: 'Si ya habías cambiado la lista de prefijos, ahora también aparecen los que trae la app de serie (EX, IN, UV). Si escribes un código entero («VE-SAN2») se toma su prefijo («VE») y te avisa si ya estaba.' },
    ],
  },
  {
    v: 153, date: '2026-12-01', items: [
      { id: '153-mantenimiento', text: 'Mantenimiento interno: el visor de planos y el visor 3D se reorganizaron en piezas más pequeñas para que los próximos cambios sean más seguros. No cambia nada a la vista; si notas algo distinto en el visor (zoom, deshacer, comparar versiones, «ver solo el plano», ratón en el 3D), márcalo como «No funciona».' },
    ],
  },
  {
    v: 152, date: '2026-12-01', items: [
      { id: '152-subir-no-se-cierra', text: 'Arreglo: a veces la ventana «Subir planos» (u otra que se abre justo después de cerrar un menú) se cerraba sola nada más aparecer.' },
    ],
  },
  {
    v: 151, date: '2026-12-01', items: [
      { id: '151-ve-san2', text: 'Equipos: se reconocen los códigos con una palabra entre el prefijo y el número, como «VE-SAN2» (ventilador del sanitario 2) o «UE-AA01». No hace falta volver a hacer el OCR: aparecen solos al abrir Equipos.' },
      { id: '151-prefijos', text: 'Nuevos tipos que se buscan por defecto: EX (extractores), IN (inyectores) y UV (unidades de ventilación).' },
    ],
  },
  {
    v: 150, date: '2026-12-01', items: [
      { id: '150-codigo-completo', text: 'Equipos: se reconoce el código completo, también lo que va después del número («UI-3.11/2», «UI-3.11/1»); antes solo se tomaba «UI-3».' },
      { id: '150-ocr-auto', text: 'Al subir planos, si el PDF trae los rótulos dibujados como líneas (SHX) o es un escaneo, el OCR empieza solo. Los PDF con su texto normal no lo necesitan.' },
      { id: '150-ocr-cola', text: 'El OCR sigue en segundo plano: si cierras la app a mitad, continúa al volver a abrirla, y si estás en otra app te avisa al terminar.' },
    ],
  },
  {
    v: 149, date: '2026-12-01', items: [
      { id: '149-ocr-rapido', text: 'OCR unas 2,5 veces más rápido: usa varios núcleos del procesador a la vez (hasta 4 lectores en paralelo, según el teléfono) y dibuja el plano por franjas en vez de una vez por trozo.' },
      { id: '149-ocr-limpio', text: 'OCR más limpio: ya no guarda como texto las rayitas del dibujo que se leían como «AN», «NN» o «LAN».' },
    ],
  },
  {
    v: 148, date: '2026-12-01', items: [
      { id: '148-ocr-sin-lector', text: 'OCR: si el lector de texto no se puede descargar (sin conexión la primera vez), la app lo explica en vez de mostrar «Algo ha fallado».' },
    ],
  },
  {
    v: 147, date: '2026-12-01', items: [
      { id: '147-ocr', text: 'Reconocer texto dibujado (OCR): si los rótulos del PDF están dibujados como líneas (fuentes SHX de AutoCAD), en el visor ⋮ › «Reconocer texto dibujado (OCR)» el teléfono los lee, también los verticales, sin conexión.' },
      { id: '147-ocr-usos', text: 'Lo reconocido se puede buscar en Planos y en el visor, y sale en Equipos y en las citas a otros planos.' },
      { id: '147-ocr-sugerencia', text: 'Si una búsqueda no encuentra nada, o falta algún equipo, la app ofrece reconocer el texto de todos los planos PDF de una vez (se puede cancelar).' },
    ],
  },
  {
    v: 146, date: '2026-12-01', items: [
      { id: '146-equipos', text: 'Nueva sección «Equipos» en el menú del proyecto: la lista de equipos (UMA-01, VEX-02, FC-3, TG-1…) sale sola del texto de tus planos PDF, agrupada por tipo y con los planos donde aparece cada uno.' },
      { id: '146-estado', text: 'Cada equipo tiene estado (Pendiente, Instalado, Probado, En marcha), descripción, notas y fotos; arriba se ve el avance de todos y se puede filtrar, buscar y descargar en CSV (Excel).' },
      { id: '146-visor', text: 'En el visor de planos los códigos de equipos salen marcados en verde: tócalos para abrir su ficha. Desde la ficha, «En los planos» te lleva a cada plano y lo marca.' },
      { id: '146-tipos', text: 'Si tus planos usan otros prefijos para los equipos, añádelos en Equipos › Tipos.' },
    ],
  },
  {
    v: 145, date: '2026-12-01', items: [
      { id: '145-orden', text: 'Mantenimiento interno: el código de la app se ordenó por áreas y se quitaron restos sin uso. No cambia nada a la vista; si notas algo distinto o que deja de funcionar, márcalo aquí.' },
    ],
  },
  {
    v: 144, date: '2026-11-30', items: [
      { id: '144-torre', text: 'Modelos 3D: el ejemplo es ahora un edificio de oficinas de 7 plantas con sótano (unos 2.200 elementos): estructura, muro cortina, ascensores, escaleras, aparcamiento y todas las instalaciones.' },
      { id: '144-instalaciones', text: 'El edificio de ejemplo trae climatización (UMA, enfriadoras, torre, conductos, cajas VAV y difusores), agua helada, rociadores, bandejas eléctricas, luminarias, cuadros y grupo electrógeno, con sus propiedades.' },
      { id: '144-interferencia', text: 'Para probar «distancia mínima»: en la Planta 3 hay un desagüe que atraviesa una viga, y los conductos principales pasan a 5 cm bajo las vigas.' },
    ],
  },
  {
    v: 143, date: '2026-11-30', items: [
      { id: '143-listo-abajo', text: 'Cámara: «Listo» pasa abajo a la derecha, junto al disparador, y el botón de cambiar de cámara (delantera/trasera) arriba a la derecha.' },
    ],
  },
  {
    v: 142, date: '2026-11-30', items: [
      { id: '142-sin-tira', text: 'Cámara: ya no aparece la fila de miniaturas encima del zoom; queda solo la última foto junto al disparador (tócala para ver y borrar las que hiciste).' },
    ],
  },
  {
    v: 141, date: '2026-11-30', items: [
      { id: '141-fecha-auto', text: 'Fotos de la cámara: la fecha y la hora se imprimen solas abajo a la izquierda, sin vista previa ni cambios en la imagen de la cámara.' },
      { id: '141-sin-menu', text: 'Cámara: se quitó el menú de ajustes; queda el botón del sello para quitar o poner la fecha y la hora (también en ⚙ › Fotos y cámara).' },
    ],
  },
  {
    v: 140, date: '2026-11-30', items: [
      { id: '140-sello-pie', text: 'Cámara: con el sello activado, la imagen se ajusta al hueco entre la barra de arriba y los botones de abajo y el sello se ve al pie de la imagen, justo donde saldrá en la foto.' },
    ],
  },
  {
    v: 139, date: '2026-11-30', items: [
      { id: '139-sello-vivo', text: 'Cámara: con el sello activado se ve en directo sobre la imagen (fecha y hora, proyecto, tu nombre y GPS), tal como saldrá en la foto.' },
      { id: '139-sello-boton', text: 'Cámara: botón del sello (tampón) en la columna de la derecha para activarlo o desactivarlo al momento (en PC, tecla S).' },
      { id: '139-ajustes-camara', text: 'Cámara: botón ⚙ con los ajustes de la cámara (qué lleva el sello, calidad de las fotos) y acceso a todos los ajustes de Fotos y cámara, sin perder las fotos hechas.' },
    ],
  },
  {
    v: 138, date: '2026-11-30', items: [
      { id: '138-cajetin', text: 'Subir planos: la app lee el código y el título de cada hoja en el cajetín (p. ej. «IM-01 INSTALACIONES MECÁNICAS») y te los propone para revisarlos antes de aplicarlos.' },
      { id: '138-sello', text: 'Fotos con sello: en ⚙ › Fotos y cámara puedes imprimir en las fotos de la cámara la fecha y hora, el proyecto, tu nombre y la ubicación GPS.' },
    ],
  },
  {
    v: 137, date: '2026-11-30', items: [
      { id: '137-verificar', text: 'Tareas con verificación en dos pasos: quien la hace la marca «Completada» y queda «Pendiente de verificar»; quien la creó o el administrador la verifica o la rechaza con un motivo (vuelve a abrirse).' },
      { id: '137-por-verificar', text: 'Menú del proyecto › Tareas › «Por verificar»: las tareas completadas que falta revisar, con su número.' },
      { id: '137-citas', text: 'Planos PDF: los códigos de otros planos escritos en el dibujo (p. ej. «VER A-501») se marcan en azul y al tocarlos se abre ese plano. Se ocultan en 👁 › Citas a otros planos.' },
    ],
  },
  {
    v: 136, date: '2026-11-30', items: [
      { id: '136-tema', text: 'Al instalar la app, el tema es Azul Acero y sigue el modo claro u oscuro del teléfono («Como el sistema»). Se puede cambiar en ⚙ › Apariencia y temas.' },
    ],
  },
  {
    v: 135, date: '2026-11-30', items: [
      { id: '135-tutoriales', text: 'Los tutoriales ya no salen solos: están en ⚙ › Tutoriales para verlos cuando quieras (allí puedes activar que salgan la primera vez que usas cada función).' },
    ],
  },
  {
    v: 134, date: '2026-11-30', items: [
      { id: '134-compartir', text: 'Compartir un proyecto (⋮ del proyecto o Equipo › Invitar a alguien): envía una copia por WhatsApp o correo, con un enlace y un código QR para abrirla.' },
      { id: '134-recibir', text: 'Quien recibe el enlace o escanea el QR llega a «Recibir un proyecto», elige el archivo y el proyecto se carga con planos, tareas y fotos.' },
      { id: '134-recibir-app', text: 'Con PlanMark instalada, también se puede tocar el archivo en WhatsApp › Compartir › PlanMark.' },
    ],
  },
  {
    v: 133, date: '2026-11-30', items: [
      { id: '133-nombre-plano', text: 'Visor de planos: abajo en el centro se ve el nombre completo del plano, con un lápiz para renombrarlo. Desaparece al ver solo el plano (⤢).' },
    ],
  },
  {
    v: 132, date: '2026-11-30', items: [
      { id: '132-avatar', text: 'Perfil: arriba se ve tu círculo con las iniciales (como en una cuenta de Google), que cambia al momento con el color y el nombre que eliges.' },
    ],
  },
  {
    v: 131, date: '2026-11-30', items: [
      { id: '131-perfil', text: 'Configuración › Perfil pide los mismos datos que un colaborador: nombre, cargo, empresa, email, teléfono y color.' },
      { id: '131-perfil-equipo', text: 'Al guardar el Perfil apareces con esos datos en el Equipo de todos tus proyectos (y en los que crees después), para que todos puedan ubicarte.' },
    ],
  },
  {
    v: 130, date: '2026-11-30', items: [
      { id: '130-config-separada', text: 'Configuración: cada opción (Perfil, Apariencia, Fotos, Avisos, Copia…) abre solo su propia ventana. En el teléfono, «Configuración» es una lista de opciones; en PC, la lista queda a la izquierda.' },
    ],
  },
  {
    v: 129, date: '2026-11-30', items: [
      { id: '129-tarea-en-foto', text: 'La tarea creada desde una foto del plano aparece pegada a la esquina del icono de la cámara, con cualquier zoom, para que se vea que está en esa foto. También las que ya habías creado así.' },
    ],
  },
  {
    v: 128, date: '2026-11-30', items: [
      { id: '128-arranque-sin-red', text: 'Con mala cobertura la app ya no se queda en el logo al abrirla: si la red no contesta en 3 segundos, abre con la copia guardada en el teléfono y la actualización se descarga después.' },
    ],
  },
  {
    v: 127, date: '2026-11-30', items: [
      { id: '127-menu-fotos', text: 'Fotos del plano: la foto ocupa toda la ventana; autor, fecha, descripción y las acciones (anotar, añadir, crear tarea, eliminar) están en un menú que se abre con el botón de abajo a la derecha.' },
    ],
  },
  {
    v: 126, date: '2026-11-30', items: [
      { id: '126-barra-horizontal', text: 'Planos con el teléfono en horizontal: la barra de herramientas se despliega hacia arriba, pegada a la derecha, desde el botón de la esquina.' },
      { id: '126-solo-plano', text: 'Botón ⤢ arriba en el visor de planos (también en el teléfono): ver solo el plano a pantalla completa; se sale con el botón de la esquina o Atrás.' },
    ],
  },
  {
    v: 125, date: '2026-11-30', items: [
      { id: '125-autoria', text: 'Planos: al mantener pulsada una anotación se ve quién la hizo y cuándo y, si alguien la cambió (moverla, tamaño, color o recorte), quién y cuándo.' },
      { id: '125-barra-sel', text: 'Con una anotación seleccionada la barra de herramientas del plano se aparta y ya no tapa copiar ni eliminar.' },
    ],
  },
  {
    v: 123, date: '2026-11-30', items: [
      { id: '123-espacio-fab', text: 'Las listas se deslizan un poco más al final: el botón + ya no tapa el ⋮ del último proyecto (ni lo último de Planos, Tareas…).' },
    ],
  },
  {
    v: 122, date: '2026-11-30', items: [
      { id: '122-menu-grande', text: 'El botón ⋮ de cada proyecto es más grande y fácil de tocar.' },
    ],
  },
  {
    v: 121, date: '2026-11-30', items: [
      { id: '121-menu-proyecto', text: 'Inicio: cada proyecto tiene su menú ⋮ con Ajustes, Descargar copia de seguridad (.zip) y Eliminar.' },
      { id: '121-eliminar-proyecto', text: 'Eliminar un proyecto avisa de que no va a la papelera (se borra para siempre), dice cuánto espacio libera y ofrece descargar su copia antes.' },
      { id: '121-importar-zip', text: 'El botón ⤓ de «Proyectos» carga también copias .zip (de un proyecto o de toda la app).' },
    ],
  },
  {
    v: 120, date: '2026-11-30', items: [
      { id: '120-parpadeo', text: 'Sin parpadeo al cambiar de pantalla (abrir un plano, volver atrás, abrir tareas…) ni al guardar algo.' },
    ],
  },
  {
    v: 119, date: '2026-11-30', items: [
      { id: '119-3d-horizontal', text: 'Visor 3D con el teléfono en horizontal: panel de detalles más estrecho a la derecha y barra de herramientas en columna pegada a él, que se despliega hacia arriba (los menús se abren a su lado).' },
      { id: '119-3d-panel-btn', text: 'Visor 3D en horizontal: el botón para ocultar o mostrar el panel de detalles queda siempre visible, aunque la barra esté plegada.' },
      { id: '119-3d-solo-modelo', text: 'Visor 3D: botón ⤢ arriba para ver solo el modelo a pantalla completa (sin la barra de título ni las del teléfono); se sale con el botón de la esquina, Esc o Atrás.' },
    ],
  },
  {
    v: 118, date: '2026-11-30', items: [
      { id: '118-avisos', text: 'Menos avisos: ya no salen las confirmaciones («Guardado», «Proyecto creado»…). Solo los de actualizar la app, borrar algo (con Deshacer), errores y los recordatorios de tareas.' },
    ],
  },
  {
    v: 117, date: '2026-11-30', items: [
      { id: '117-camara', text: 'Cámara renovada: controles de cristal, zoom con pastillas (1× 2× 5×), flash en un solo botón, cuadrícula y miniaturas con vista previa.' },
      { id: '117-video', text: 'La cámara graba vídeo: elige «Vídeo» abajo (o desliza sobre la imagen), toca el botón rojo para grabar y otra vez para parar.' },
      { id: '117-video-plano', text: 'Los puntos de fotos del plano, las tareas y los partes admiten vídeos (de la cámara o de la galería) y se ven con su reproductor.' },
      { id: '117-camara-horizontal', text: 'Cámara con el teléfono en horizontal: los controles pasan a la derecha.' },
    ],
  },
  {
    v: 116, date: '2026-11-30', items: [
      { id: '116-novedades', text: 'Esta pantalla: novedades de cada versión, con «Funciona / No funciona» para cada cambio.' },
      { id: '116-comentarios', text: '⚙ › Enviar comentarios: cuenta un fallo o una idea y envíalo por WhatsApp, correo u otra app, con el informe técnico.' },
      { id: '116-offline', text: 'El lector de planos PDF, la descarga en PDF y el visor 3D van dentro de la app: ya no dependen de otras webs.' },
      { id: '116-vivienda', text: 'Modelos 3D: el ejemplo es una vivienda de dos plantas que se crea al momento, sin descargar nada.' },
      { id: '116-bienvenida', text: 'Bienvenida al abrir la app por primera vez.' },
    ],
  },
  {
    v: 115, date: '2026-11-29', items: [
      { id: '115-auditoria', text: 'Revisión general: la app es más ligera y el código más ordenado (no debería notarse nada distinto).' },
    ],
  },
  {
    v: 114, date: '2026-11-29', items: [
      { id: '114-fantasma', text: 'PC: al abrir un proyecto ya no aparece un instante el menú lateral encima del inicio.' },
    ],
  },
  {
    v: 113, date: '2026-11-29', items: [
      { id: '113-inicio-oscuro', text: 'Inicio en los temas oscuros: fondo negro y tarjetas de proyecto con el color del tema.' },
      { id: '111-inicio-claro', text: 'Inicio en los temas claros: fondo blanco y tarjetas con el color del tema.' },
    ],
  },
  {
    v: 112, date: '2026-11-29', items: [
      { id: '112-papelera', text: 'Papelera: toca un elemento (o «Ver») para ver el plano, la tarea, las fotos o el modelo antes de restaurarlo.' },
    ],
  },
  {
    v: 110, date: '2026-11-29', items: [
      { id: '110-3d-panel', text: 'Visor 3D: el ✕ del panel de detalles quita la selección; botones Centrar, Ocultar y Aislar completos en el teléfono.' },
      { id: '107-3d-barra', text: 'Visor 3D en el teléfono: barra plegada abajo a la derecha (como en los planos) y detalles a la izquierda.' },
      { id: '106-3d-cara', text: 'Visor 3D: plano de corte desde una cara del modelo (Corte › Cara).' },
    ],
  },
  {
    v: 105, date: '2026-11-29', items: [
      { id: '105-barra-plano', text: 'Visor de planos: la barra de herramientas va abajo a la derecha y en el teléfono se abre plegada.' },
      { id: '101-3d-raton', text: 'Visor 3D en PC: ratón como en Navisworks (rueda, botón central, Mayús + central) y panel de propiedades lateral.' },
    ],
  },
];

export const CURRENT_VERSION = CHANGES[0].v;

const MARKS_KEY = 'obraplan.feedbackMarks';
const SEEN_KEY = 'obraplan.newsSeen';

/** Respuestas guardadas: { [id]: 'ok' | 'ko' }. */
export function readMarks() {
  try {
    return JSON.parse(localStorage.getItem(MARKS_KEY)) || {};
  } catch {
    return {};
  }
}
export function setMark(id, value) {
  const m = readMarks();
  if (value) m[id] = value;
  else delete m[id];
  try {
    localStorage.setItem(MARKS_KEY, JSON.stringify(m));
  } catch {
    /* sin almacenamiento */
  }
}

/**
 * Tras actualizar la app: devuelve la versión nueva si hay novedades que esta persona aún no vio (una sola vez).
 * En la primera instalación no avisa (todo es nuevo); `hasData` = ya tenía proyectos (venía de una versión anterior
 * a la que guardaba esta marca).
 */
export function unseenNews(hasData = false) {
  let seen = null;
  try {
    seen = Number(localStorage.getItem(SEEN_KEY)) || null;
    localStorage.setItem(SEEN_KEY, String(CURRENT_VERSION));
  } catch {
    return null;
  }
  return (seen ? seen < CURRENT_VERSION : hasData) ? CURRENT_VERSION : null;
}
