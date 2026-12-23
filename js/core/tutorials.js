// Tutoriales de la app (nº 84). Cada función tiene un tutorial corto, en pasos, en Configuración › Tutoriales. Desde la v135
// no salen solos salvo que el usuario lo active allí (entonces salen la primera vez que usa cada función). Un paso puede señalar un elemento de la pantalla
// (`target`): se ilumina con un foco y el resto se oscurece.
//
// Estado (por dispositivo y sincronizado con la cuenta, ver prefs.js):
//   localStorage obraplan.tutorialsSeen = ["visor", ...]   tutoriales ya vistos u omitidos
//   localStorage obraplan.tutorialsAuto = '1'              mostrarlos solos (por defecto, no)

import { esc, trackOverlay } from './ui.js';
import { icon } from './icons.js';
import { CLIP_DEMO } from './tutdemos.js';

const SEEN_KEY = 'obraplan.tutorialsSeen';
const AUTO_KEY = 'obraplan.tutorialsAuto';
const isDesk = () => matchMedia('(min-width: 901px) and (pointer: fine)').matches;

/**
 * Catálogo. `title` corto y preciso (lista de Tutoriales); `summary` = de qué trata (una línea);
 * `steps` = [{ title, text (HTML sencillo), target? (selector), desk? / mobile? (solo en PC / solo en táctil) }].
 */
export const TUTORIALS = [
  {
    id: 'bienvenida', icon: 'home', title: 'Primeros pasos', summary: 'Qué es PlanMark, tus proyectos y dónde están tus datos',
    steps: [
      { title: 'Bienvenido a PlanMark', text: 'Gestiona tus obras desde el móvil o el PC: <b>planos</b> con tareas y anotaciones, <b>fotos</b> en obra, <b>mediciones</b>, partes e inspecciones.' },
      { title: 'Tus proyectos', text: 'Cada obra es un <b>proyecto</b>. Toca una tarjeta para abrirlo: entrarás directamente en sus planos. Con <b>+</b> creas uno nuevo.', target: '.project-grid, #new-fab, #new' },
      { title: 'Configuración de la app', text: 'En <b>⚙</b> eliges la calidad de las fotos, los avisos y las copias de seguridad. Ahí también están estos <b>tutoriales</b> para volver a verlos.', target: '[data-appmenu]' },
      { title: 'Tus datos están en este teléfono', text: 'Sin servidor, todo se guarda en este dispositivo. Haz una <b>copia de seguridad</b> de vez en cuando (⚙ › Copia de seguridad): si se borran los datos del navegador, la copia es la única forma de recuperarlos.' },
    ],
  },
  {
    id: 'planos', icon: 'plans', title: 'Organizar planos', summary: 'Carpetas, subir PDF, buscar y la papelera',
    steps: [
      { title: 'Carpetas por especialidad', text: 'Agrupa los planos en <b>carpetas y subcarpetas</b> (Climatización › Ventilación…). Toca una carpeta para desplegarla; su <b>⋮</b> permite subir planos ahí, renombrarla, moverla o descargarla en PDF.', target: '.folder-list' },
      { title: 'Subir planos', text: 'Con <b>+</b> subes PDF o imágenes. Si un PDF tiene varias páginas, eliges entre <b>separarlas</b> (un plano por página) o <b>mantenerlas en un documento</b>. La subida sigue en segundo plano.', target: '#plans-fab, #upload' },
      { title: 'Buscar', text: 'El buscador encuentra planos y carpetas por su nombre y también <b>palabras escritas dentro de los PDF</b>, como el nombre de un equipo.', target: '#q' },
      { title: 'Nada se pierde al borrar', text: 'Lo que eliminas va a la <b>papelera</b> durante 30 días: planos, tareas, fotos y adjuntos. Desde ahí lo restauras.', target: '#trash-btn' },
    ],
  },
  {
    id: 'visor', icon: 'eye', title: 'Moverte por el plano', summary: 'Zoom nítido, cambiar de plano, capas y menú',
    steps: [
      { title: 'Zoom con calidad original', text: 'Pellizca con dos dedos (o usa la rueda del ratón) para acercarte. Al ampliar, el plano se redibuja desde el PDF y se ve <b>nítido a cualquier zoom</b>.' },
      { title: 'Cambiar de plano', text: 'Toca el <b>nombre del plano</b> para abrir la lista de planos agrupada por carpetas, con buscador.', target: '#sheet-switch' },
      { title: 'Qué se ve: capas 👁', text: 'Muestra u oculta tareas por estado, fotos, enlaces, anotaciones y hasta <b>anotaciones de un color concreto</b>.', target: '#filters-toggle' },
      { title: 'Más opciones ⋮', text: 'Lista de tareas del plano, comparar versiones, <b>descargar PDF con anotaciones</b>, buscar texto en el plano y ajustar a la pantalla.', target: '#viewer-more' },
      { title: 'Barra de herramientas', text: 'A la derecha: <b>tarea</b>, <b>enlaces y adjuntos</b>, <b>fotos</b>, <b>anotar</b>, deshacer y rehacer. Con ▾ la pliegas para ver más plano.', target: '#view-rail' },
    ],
  },
  {
    id: 'tareas-plano', icon: 'pin', title: 'Crear tareas en el plano', summary: 'Marcar un problema en su sitio exacto del plano',
    steps: [
      { title: 'Elige el punto', text: 'Con el modo <b>tarea</b> activo, toca el punto del plano donde está el problema y rellena título, responsable, prioridad y fecha.' },
      { title: 'Los pines', text: 'Cada tarea queda como un <b>pin numerado</b> del color de su estado (alta, media, baja, completada, verificada). Tócalo para abrir su ficha.' },
      { title: 'Reubicar', text: 'Arrastra un pin para moverlo (solo quien creó la tarea). Se puede deshacer con ↶.' },
    ],
  },
  {
    id: 'anotar', icon: 'pencil', title: 'Dibujar y resaltar', summary: 'Lápiz, rotulador, formas, texto, color y deshacer',
    steps: [
      { title: 'Herramientas', text: 'Los botones con un triángulo ◢ esconden más herramientas: tócalos para elegir <b>lápiz, rotulador o resaltar zona</b>, <b>líneas y formas</b> o <b>mediciones</b>.', target: '.markup-rail' },
      { title: 'Color y grosor', text: 'El círculo de color abre los 10 colores y 3 grosores. La herramienta y el color se recuerdan.', target: '[data-group-btn="style"]' },
      { title: 'Dibujar', text: 'Dibuja con <b>un dedo</b> (sale una lupa para ver el punto exacto) y mueve o haz zoom con <b>dos dedos</b>. Solo se puede dibujar <b>dentro de la hoja</b>.' },
      { title: 'Deshacer y terminar', text: '<b>↶ ↷</b> deshacen y rehacen. Con <b>✓</b> terminas de anotar.', target: '#markup-done' },
    ],
  },
  {
    id: 'formas', icon: 'shapes', title: 'Líneas, zonas y copias', summary: 'Línea múltiple, resaltar zona, seleccionar y copiar',
    steps: [
      { title: 'Línea múltiple', text: 'Traza un tramo; el siguiente trazo <b>sigue desde el final del anterior</b>, empiece donde empiece. Pulsa <b>Terminar línea</b> al acabar. ↶ quita el último tramo.' },
      { title: 'Resaltar zona', text: 'Traza el contorno en tramos y termina el último <b>sobre el primer punto</b> (el círculo grande): el interior queda resaltado. Si no la cierras, la app te avisa.' },
      { title: 'Seleccionar', text: '<b>Mantén pulsada</b> una anotación para seleccionarla: arrástrala, cambia su tamaño con los círculos, su color o elimínala.' },
      { title: 'Copiar ⧉', text: 'Con una anotación seleccionada, <b>⧉</b> crea una copia al lado, ya seleccionada para llevarla a su sitio. Ideal para elementos repetidos.' },
    ],
  },
  {
    id: 'recortar', icon: 'alert', title: 'Recortar resaltado', summary: 'Función experimental: borrar parte de un resaltado con un recuadro',
    steps: [
      { title: 'Así funciona', demo: CLIP_DEMO, text: 'Función <b>experimental</b>: aún está en pruebas y puede no comportarse bien en todos los casos. Si algo sale mal, <b>↶</b> lo deshace.' },
      { title: 'Ajusta el recuadro', text: 'Arrastra el recuadro y sus <b>círculos</b> para cubrir la parte del resaltado, línea o forma que quieres recortar. Lo de fuera queda oscurecido.' },
      { title: 'Recorta', text: '<b>Borrar dentro</b> quita lo que cubre el recuadro; <b>Dejar solo dentro</b> quita lo de fuera. El trazo original no se pierde: se puede deshacer.', target: '#clip-cut' },
    ],
  },
  {
    id: 'medir', icon: 'ruler', title: 'Medir distancias y áreas', summary: 'Calibrar la escala y medir sobre el plano',
    steps: [
      { title: 'Primero, la escala', text: 'Toca <b>«Sin escala»</b> y elige la escala del plano (1:50, 1:100…) o traza una línea sobre una <b>cota conocida</b> con la herramienta Calibrar. Si todos los planos tienen la misma, ponla una sola vez en <b>Ajustes</b> del proyecto.' },
      { title: 'Distancia', text: 'Arrastra de un punto a otro: la medida aparece en metros junto a la línea.' },
      { title: 'Recorrido y área', text: '<b>Recorrido</b>: toca cada punto y pulsa Terminar (suma los tramos). <b>Área</b>: toca los vértices y cierra tocando el primero.' },
    ],
  },
  {
    id: 'metrar', icon: 'tape', title: 'Metrados (beta)', summary: 'Función en pruebas: metros de cada instalación y su avance',
    steps: [
      { title: 'Función beta', text: 'Metrar está <b>en pruebas</b>: puede fallar o cambiar. Comprueba los metros antes de usarlos en una valorización o en un pedido.' },
      { title: 'Traza el recorrido', text: 'Crea una <b>partida</b> (por ejemplo, «Ducto de impulsión») y recorre la instalación tramo a tramo: cada arrastre sigue desde el final del anterior. Los metros salen de la <b>escala del plano</b>.' },
      { title: 'Pinta el avance', text: 'Con <b>Pintar avance</b> pasa el dedo por lo ejecutado, o toca un tramo para marcarlo entero. En el menú <b>Metrados</b> verás el avance por semana y por mes, y el Excel.' },
    ],
  },
  {
    id: 'fotos', icon: 'camera', title: 'Fotos y vídeos en el plano', summary: 'Hacer fotos o grabar vídeos y colocarlos donde se hicieron',
    steps: [
      { title: 'Colocar fotos y vídeos', text: 'Con el modo <b>fotos</b> activo, toca el punto del plano y elige la <b>cámara</b> o la galería. Puedes hacer varias fotos y vídeos seguidos.' },
      { title: 'La cámara', text: 'Abajo eliges <b>Foto</b> o <b>Vídeo</b> (también deslizando sobre la imagen). Tiene <b>zoom</b> (pellizco o 1× 2× 5×), <b>flash</b>, <b>cuadrícula</b> y micrófono a la derecha, y la cámara y resolución arriba. Las fotos se guardan en su calidad original y los vídeos en 720p.' },
      { title: 'Ver y anotar', text: 'Toca el icono de cámara del plano para ver fotos y vídeos a pantalla completa, <b>anotar</b> las fotos o crear una tarea a partir de ellos. Mantén pulsado para moverlos o eliminarlos.' },
    ],
  },
  {
    id: 'enlaces', icon: 'open', title: 'Enlaces y adjuntos', summary: 'Saltar a otro plano y adjuntar vídeos o archivos',
    steps: [
      { title: 'Enlace a otro plano', text: 'Coloca un punto que <b>abre otro plano</b> al tocarlo (por ejemplo, de la planta al detalle).' },
      { title: 'Adjuntar vídeo o archivo', text: 'Coloca un clip con vídeos, PDF o documentos en un punto del plano. Los vídeos se reducen a 720p para ocupar menos.' },
      { title: 'Editarlos', text: 'Mantén pulsado un enlace o adjunto para abrirlo, cambiarlo, moverlo o eliminarlo.' },
    ],
  },
  {
    id: 'buscar-texto', icon: 'search', title: 'Buscar texto en los planos', summary: 'Encontrar un equipo o rótulo escrito en un PDF',
    steps: [
      { title: 'Desde Planos', text: 'Escribe en el buscador (p. ej. <b>UMA-01</b>): debajo aparecen los planos que contienen esa palabra, con el texto encontrado marcado.' },
      { title: 'En el plano', text: 'Al abrir un resultado, el plano se acerca y <b>resalta la palabra</b> unos segundos. Con <b>˄ ˅</b> pasas a la siguiente coincidencia.' },
      { title: 'Desde el visor', text: 'También en <b>⋮ › Buscar texto en el plano</b> (o Ctrl+F en el PC). Solo funciona con planos PDF, no con imágenes escaneadas.' },
      { title: 'Texto dibujado', text: 'Si un rótulo se ve pero no se encuentra, está dibujado como líneas (fuentes SHX de AutoCAD). Usa <b>⋮ › Reconocer texto dibujado (OCR)</b>: el teléfono lo lee y desde ese momento se puede buscar.' },
    ],
  },
  {
    id: 'tareas', icon: 'tasks', title: 'Gestionar tareas', summary: 'Lista, tablero, filtros, estados y comentarios',
    steps: [
      { title: 'Lista y tablero', text: 'Cambia entre la <b>lista</b> y el <b>tablero</b> por estados (en el tablero arrastras tarjetas de una columna a otra).' },
      { title: 'Filtros', text: 'Filtra por estado, categoría, responsable, plano o solo las vencidas. Busca por texto.' },
      { title: 'Ficha de la tarea', text: 'Toca una tarea para ver todo: plano, fotos, lista de verificación, comentarios e historial. Solo quien la creó la edita; su <b>responsable</b> y el administrador pueden cambiar su <b>estado</b>.' },
      { title: 'Varias a la vez', text: 'Marca varias tareas para cambiar su estado o responsable de golpe, o eliminarlas (van a la papelera).' },
    ],
  },
  {
    id: 'panel', icon: 'dashboard', title: 'Panel del proyecto', summary: 'Resumen de tareas y avance semanal y general',
    steps: [
      { title: 'Resumen que se despliega', text: 'Toca cada tarjeta (abiertas, vencidas, cerradas…) para ver su <b>detalle</b> debajo: por responsable, por categoría, lista de vencidas…', target: '.kpis' },
      { title: 'Avance de tareas', text: '<b>Esta semana</b>: tareas que vencen o se cerraron esta semana. <b>General</b>: todas las del proyecto. Mide las tareas, no el avance real de la obra.', target: '.progress-card' },
      { title: 'Gráfico', text: 'Al final, el gráfico muestra la evolución: avance, pendientes, ritmo de cierre y categorías.' },
    ],
  },
  {
    id: 'partes', icon: 'forms', title: 'Partes e inspecciones', summary: 'Partes diarios, calidad, seguridad y firma',
    steps: [
      { title: 'Crear un parte', text: 'Elige una plantilla (parte diario, calidad, seguridad) o crea las tuyas. Rellena las respuestas, añade fotos y <b>firma con el dedo</b>.' },
      { title: 'No conformidades', text: 'Desde una respuesta «No conforme» puedes crear una <b>tarea</b> directamente.' },
      { title: 'Cerrar y compartir', text: 'Al cerrar el parte queda fijo y puedes sacarlo en <b>PDF</b>.' },
    ],
  },
  {
    id: 'equipos', icon: 'fan', title: 'Equipos', summary: 'Equipos, tableros y otros elementos que marcas en los planos',
    steps: [
      { title: 'Agregar en el plano', text: 'En el visor, pulsa <b>＋</b> en la barra de herramientas y elige <b>Equipo</b>, <b>Tablero</b> u otra categoría (con <b>Nueva categoría…</b> creas las tuyas). Toca el punto del plano y escribe su nombre, p. ej. <b>UMA-01</b>.' },
      { title: 'Por carpeta y categoría', text: 'Cada carpeta de planos tiene sus propios elementos: el mismo nombre en dos estaciones son dos elementos distintos. En esta lista salen agrupados por categoría y puedes elegir la carpeta arriba.' },
      { title: 'Estado y fotos', text: 'Toca uno para marcarlo como <b>Pendiente</b>, <b>Instalado</b>, <b>Probado</b> o <b>En marcha</b>, y añadir descripción, notas (marca, modelo, serie) y fotos. Desde la ficha, <b>En los planos</b> te lleva a donde está.' },
    ],
  },
  {
    id: 'modelos3d', icon: 'cube', title: 'Modelos 3D', summary: 'Subir el modelo de Navisworks o Revit y verlo en el teléfono',
    steps: [
      { title: 'Qué formatos', text: 'PlanMark abre <b>FBX</b> (Navisworks: Archivo › Exportar › FBX), <b>IFC</b> (Revit: Archivo › Exportar › IFC), <b>GLB</b> y <b>OBJ</b>. Los .nwd/.nwc de Navisworks son cerrados: hay que exportarlos. También valen comprimidos (<b>.ifczip</b>, <b>.zip</b>, <b>.gz</b>).' },
      { title: 'Subir', text: 'Pulsa <b>Subir modelo</b>. El archivo se guarda en el teléfono y entra en las copias de seguridad, como los planos.' },
      { title: 'Enlazar desde un plano', text: 'En el visor del plano, <b>Enlaces › Enlace</b> también permite elegir un modelo 3D: tocar el punto lo abre. Un FBX/IFC adjunto en el plano se abre con <b>Ver en 3D</b>.' },
    ],
  },
  {
    id: 'modelos3d-visor', icon: 'cube', title: 'Recorrer un modelo 3D', summary: 'Girar, cortar, capas, propiedades y vistas guardadas',
    steps: [
      { title: 'Moverte', text: '<b>1 dedo</b> gira, <b>2 dedos</b> mueven y hacen zoom hacia donde apuntas. <b>Doble toque</b> sobre un elemento centra el giro en él. En PC, como en Navisworks: <b>rueda</b> zoom, <b>botón central</b> mover, <b>Mayús + central</b> (o arrastrar) girar; un <b>clic</b> en un elemento (o <b>Ctrl + Mayús + central</b> y soltar sobre un punto) lo fija como punto de giro y de zoom (punto verde).' },
      { title: 'Elegir un elemento', text: 'Un toque lo resalta en naranja y muestra su nombre, tipo, tamaño y propiedades (en IFC, todas las de Revit). Puedes <b>Centrar</b>, <b>Ocultar</b> o <b>Aislar</b>. Las propiedades salen en un <b>panel a un lado</b> que no tapa el modelo; el botón ▯ de la barra (tecla I) lo enciende o lo apaga.' },
      { title: 'Buscar', text: 'La <b>lupa</b> encuentra elementos por nombre, medida, piso o propiedad: los resalta y atenúa lo demás. Sin escribir, muestra el modelo por <b>pisos</b>, <b>sistemas</b> y <b>tipos</b>; <b>Aislar</b> deja solo ese grupo.' },
      { title: 'Tareas en el modelo', text: 'Elige un elemento y pulsa <b>Tarea</b>, o crea una con el botón del <b>pin</b> tocando un punto. Desde la ficha de la tarea, <b>Ver en el modelo</b> te lleva al sitio.' },
      { title: 'Corte y capas', text: 'El <b>plano de corte</b> secciona el modelo en planta o en alzado para ver el interior; con <b>Cara</b> tocas una cara del modelo y el corte sale desde ella, paralelo. En <b>Capas</b> ocultas especialidades o tipos de elemento.' },
      { title: 'Calidad de imagen', text: 'En <b>Vistas › Calidad de imagen</b>: <b>Básico</b> para teléfonos sencillos (más fluido), <b>Medio</b> equilibrado y <b>Alto</b> con resolución completa, sombras y aristas. Por defecto se elige sola según tu teléfono.' },
      { title: 'Medir', text: 'El botón de la <b>regla</b> abre las mediciones: distancias, ángulos, áreas, distancia mínima entre dos objetos y coordenadas.' },
      { title: 'Vistas', text: 'Planta, alzados y 3D en un toque. <b>Guardar la vista actual</b> recuerda la cámara y el corte. Si el modelo sale tumbado, cambia el <b>eje vertical</b>.' },
    ],
  },
  {
    id: 'medir3d', icon: 'ruler', title: 'Medir en el modelo 3D', summary: 'Distancias, ángulos, áreas y distancia mínima entre objetos',
    steps: [
      { title: 'Herramientas', text: '<b>Distancia</b> (2 puntos), <b>Varios puntos</b> (desde un origen), <b>Acumulado</b> (recorrido), <b>Ángulo</b>, <b>Área</b>, <b>Distancia mínima</b> entre dos objetos y <b>Coordenadas</b> de un punto.' },
      { title: 'Precisión con el dedo', text: 'Un toque coloca el punto. <b>Mantén pulsado</b> y aparece una retícula por encima del dedo con lupa: muévela y suelta para colocarlo. El <b>imán</b> se engancha a vértices (□) y aristas (△).' },
      { title: 'Bloqueos y componentes', text: 'Bloquea la medida a <b>X, Y o Z</b>, <b>perpendicular</b> o <b>paralela</b> a la superficie del primer punto. Cada distancia muestra ΔX, ΔY y ΔZ con líneas de colores.' },
      { title: 'Unidades y vistas', text: 'Elige mostrar en m, cm, mm, pies o pulgadas. Al <b>guardar una vista</b> se guardan también las mediciones.' },
      { title: 'En PC', text: '<b>M</b> mide, <b>1–7</b> eligen herramienta, <b>X/Y/Z/P/L</b> bloquean, <b>S</b> imán, <b>Intro</b> termina, <b>Retroceso</b> quita el último punto, <b>Supr</b> borra todo y <b>Esc</b> sale.', desk: true },
    ],
  },
  {
    id: 'papelera', icon: 'trash', title: 'Papelera', summary: 'Recuperar lo eliminado durante 30 días',
    steps: [
      { title: 'Qué guarda', text: 'Planos, tareas, fotos del plano, adjuntos y enlaces eliminados. Cada elemento indica quién lo eliminó y cuántos días le quedan.' },
      { title: 'Restaurar o eliminar', text: '<b>Restaurar</b> lo devuelve a su sitio. <b>Eliminar</b> lo borra para siempre. A los 30 días se borra solo.' },
    ],
  },
  {
    id: 'copias', icon: 'upload', title: 'Copias de seguridad', summary: 'Guardar y recuperar todos tus datos',
    steps: [
      { title: 'Copia en el teléfono', text: 'Crea un <b>.zip</b> con todos tus proyectos, planos y fotos en Descargas o en una carpeta que elijas.' },
      { title: 'Copia diaria', text: 'Activa el recordatorio diario a la hora que prefieras. Si hay Google Drive conectado, también se sube allí (con la opción de esperar a tener WiFi).' },
      { title: 'Restaurar', text: 'En un teléfono nuevo, abre la app y restaura el .zip: todo vuelve tal cual.' },
    ],
  },
  {
    id: 'teclado', icon: 'grid', title: 'Atajos de teclado (PC)', summary: 'Trabajar más rápido con ratón y teclado',
    steps: [
      { title: 'En el plano', text: '<b>Ctrl+F</b> buscar texto · <b>Ctrl+Z / Ctrl+Y</b> deshacer y rehacer · <b>F</b> ver solo el plano · <b>Esc</b> cerrar.' },
      { title: 'Anotaciones', text: 'Con una anotación seleccionada: <b>Supr</b> eliminar, <b>Ctrl+D</b> copiar, <b>Esc</b> soltar. Con una línea, zona o medida a medias: <b>Intro</b> terminar y <b>Retroceso</b> quitar el último tramo.' },
      { title: 'Zoom', text: '<b>Rueda del ratón</b> para acercar y alejar el plano; en las fotos, <b>Ctrl + rueda</b>.' },
    ],
  },
];
const byId = Object.fromEntries(TUTORIALS.map((t) => [t.id, t]));

// ---------- Estado ----------
const readSeen = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'));
  } catch {
    return new Set();
  }
};
const markSeen = (id) => {
  const s = readSeen();
  s.add(id);
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...s]));
  } catch {
    /* sin almacenamiento */
  }
};
export const tutorialSeen = (id) => readSeen().has(id);
export const autoTutorials = () => {
  try {
    const v = localStorage.getItem(AUTO_KEY);
    // Por defecto no salen solos (v135): solo si el usuario lo activa en Configuración › Tutoriales
    return v === '1';
  } catch {
    return false;
  }
};
export function setAutoTutorials(on) {
  try {
    localStorage.setItem(AUTO_KEY, on ? '1' : '0');
  } catch {
    /* sin almacenamiento */
  }
}
/** Vuelve a mostrar todos los tutoriales la próxima vez que se use cada función. */
export function resetTutorials() {
  try {
    localStorage.removeItem(SEEN_KEY);
  } catch {
    /* sin almacenamiento */
  }
}

/**
 * La primera vez que se usa una función: muestra su tutorial (si los automáticos están activos, no se ha visto y no hay
 * otra ventana abierta). Se espera un momento para que la pantalla termine de pintarse.
 */
let showing = null;
export function maybeTutorial(id, delay = 650) {
  if (!byId[id] || !autoTutorials() || tutorialSeen(id) || showing) return;
  if (id === 'teclado' && !isDesk()) return;
  setTimeout(() => {
    if (showing || tutorialSeen(id)) return;
    if (document.querySelector('#modal-root > *, .drawer, .tut-wrap, .camera, .sheet-picker-wrap, .app-menu-wrap')) return;
    openTutorial(id, { auto: true });
  }, delay);
}

// ---------- Ventana del tutorial ----------
export function openTutorial(id, { auto = false } = {}) {
  const tut = byId[id];
  if (!tut || showing) return;
  const steps = tut.steps.filter((s) => (s.desk ? isDesk() : s.mobile ? !isDesk() : true));
  let i = 0;
  const wrap = document.createElement('div');
  wrap.className = 'tut-wrap';
  wrap.innerHTML = `
    <div class="tut-spot hidden"></div>
    <section class="tut-card" role="dialog" aria-modal="true" aria-labelledby="tut-title">
      <header class="tut-head">
        <span class="tut-ico">${icon(tut.icon, 22)}</span>
        <div><small class="tut-kicker">Tutorial · ${esc(tut.title)}</small><h2 id="tut-title"></h2></div>
        <button type="button" class="icon-btn tut-x" data-tut="close" aria-label="Cerrar el tutorial">${icon('close', 18)}</button>
      </header>
      <div class="tut-demo-box"></div>
      <p class="tut-text"></p>
      <div class="tut-dots">${steps.map((_, k) => `<span data-dot="${k}"></span>`).join('')}</div>
      <footer class="tut-foot">
        <button type="button" class="btn btn-sm tut-skip" data-tut="skip">${auto ? 'Omitir' : 'Cerrar'}</button>
        <span class="spacer"></span>
        <button type="button" class="btn btn-sm" data-tut="prev">Anterior</button>
        <button type="button" class="btn btn-sm btn-primary" data-tut="next">Siguiente</button>
      </footer>
      ${auto ? '<label class="tut-off"><input type="checkbox" data-tut="off" /> No mostrar tutoriales automáticamente</label>' : ''}
    </section>`;
  document.body.append(wrap);
  showing = id;
  const spot = wrap.querySelector('.tut-spot');
  const card = wrap.querySelector('.tut-card');
  const visible = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight ? r : null;
  };
  const place = () => {
    const s = steps[i];
    const el = s.target ? [...document.querySelectorAll(s.target)].find((e) => visible(e)) : null;
    const r = visible(el);
    wrap.classList.toggle('has-spot', !!r);
    spot.classList.toggle('hidden', !r);
    if (r) {
      const pad = 6;
      Object.assign(spot.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
      // La tarjeta se coloca en la mitad de la pantalla que no tapa lo señalado
      card.classList.toggle('tut-top', r.top + r.height / 2 > innerHeight * 0.55);
    } else card.classList.remove('tut-top');
  };
  const draw = () => {
    const s = steps[i];
    card.querySelector('#tut-title').textContent = s.title;
    card.querySelector('.tut-text').innerHTML = s.text; // texto propio de la app (sin datos del usuario)
    card.querySelector('.tut-demo-box').innerHTML = s.demo || ''; // ejemplo animado (nº 187); se reinicia al volver al paso
    card.querySelectorAll('[data-dot]').forEach((d) => d.classList.toggle('on', Number(d.dataset.dot) === i));
    card.querySelector('[data-tut=prev]').disabled = i === 0;
    card.querySelector('[data-tut=next]').textContent = i === steps.length - 1 ? 'Entendido' : 'Siguiente';
    card.querySelector('.tut-kicker').textContent = `Tutorial · ${tut.title} · ${i + 1}/${steps.length}`;
    card.classList.remove('tut-step-in');
    void card.offsetWidth;
    card.classList.add('tut-step-in');
    place();
  };
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    markSeen(id); // visto u omitido: no vuelve a salir solo
    showing = null;
    wrap.classList.add('closing');
    window.removeEventListener('resize', place);
    document.removeEventListener('keydown', onKey, true);
    setTimeout(() => wrap.remove(), 220);
  };
  const go = (d) => {
    if (i + d >= steps.length) return close();
    i = Math.max(0, i + d);
    draw();
  };
  const onKey = (e) => {
    if (!wrap.isConnected) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  };
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tut]');
    if (!b) return;
    const a = b.dataset.tut;
    if (a === 'next') go(1);
    else if (a === 'prev') go(-1);
    else if (a === 'close' || a === 'skip') close();
    else if (a === 'off') setAutoTutorials(!b.checked);
  });
  // Deslizar a los lados para pasar de paso (táctil)
  let sx = null;
  card.addEventListener('pointerdown', (e) => (sx = e.target.closest('button, input, label') ? null : e.clientX));
  card.addEventListener('pointerup', (e) => {
    if (sx == null) return;
    const dx = e.clientX - sx;
    sx = null;
    if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
  });
  window.addEventListener('resize', place);
  document.addEventListener('keydown', onKey, true);
  trackOverlay(wrap, close);
  draw();
}
