// Vocabulario del buscador de Especificaciones (nº 290): sinónimos de obra, palabras que casi no dicen nada y qué medida se espera en cada
// pregunta. No importa nada, para poder examinarlo también fuera del navegador.

/** Sin tildes y en minúsculas. */
export const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const list = (s) => new Set(s.trim().split(/\s+/));

/** Palabras que no se buscan. */
export const STOP = list(`a al algo algun alguna algunas alguno algunos ante antes aqui asi aun cada como con contra cual cuales cuando cuanta cuantas cuanto cuantos de debe deben deberia deberian
del desde donde dos e el ella ellas ellos en entre era es esa esas ese eso esos esta estan estas este esto estos fue fueron ha haber hace hacen hacer han hasta hay la las le les lo los mas me mi
muy necesita necesitan necesito ni nos o os otra otras otro otros para pero por porque pues que quien quienes se sea sean segun ser si sin sobre solo son su sus tal tambien tan tanto te tener tengo tiene tienen
todo todos toda todas tu u un una unas uno unos va van y ya yo dice dicen dime indica indican explica quiero saber puedo puede pueden favor documento documentos proyecto lleva llevan llevar
pasa pasaria ocurre hola gracias no cuales ir requiere requieren existe existen habra sera seran pone ponen hizo
the of and to in is for on with what which shall be are by from at or an as how much many does do when where who`);

/** Palabras que acompañan: ayudan a desempatar, pero no cuentan como lo que se busca. */
export const WEAK = list(`usar usa usan uso utiliza utilizan utilizar emplea emplean instala instalan instalar coloca colocan colocar poner hecho aplica aplican aplicar
maximo maxima maximos maximas minimo minima minimos minimas permitido permitida permitidos permite permiten permisible admisible admite admiten tipo tipos clase cantidad total valor medida medidas
material materiales sistema sistemas equipo equipos cuesta entregar entrega entregan hay correcto adecuado obra metro metros dia dias mes meses hora horas minuto minutos segundo segundos ano anos
demora tarda dura tiempo empieza termina terminar terminan puesta sacar saca sacan pasar dar dejar deja dejan sirve servir toca tomar toman hacerse realiza realizan realizar debo mueve mueven arranca arrancan significa significado definicion porcentaje obligatorio obligatoria`);

/**
 * Palabras que en obra se usan una por otra, un grupo por línea (español e inglés). Varias palabras, con «_»: «pozo_tierra» coincide si
 * están juntas, aunque haya «a», «de» o «la» entre ellas.
 */
const GROUPS = `ducto conducto duct ductwork
tablero cuadro gabinete panel switchboard
tuberia tubo caneria pipe piping
espesor grosor thickness
altura elevacion cota height
aislamiento aislante aislar insulation
soporte colgador soporteria sujecion colgar support hanger
cable conductor wire cabling
plazo duracion cronograma deadline
prueba probar ensayo ensayar test testing tested
norma codigo estandar normativa reglamento standard
pintura pintar recubrimiento revestimiento painting coating
caudal flujo flow airflow
ruido acustico sonoro noise
humo smoke
incendio fuego fire
compuerta damper
cortafuego cortafuegos fire_damper
ventilador extractor inyector fan
perno tornillo bolt
peso carga weight load
plano dibujo drawing
proteccion proteger protection
sello sellador sellante sellar sellado junta sealing sealant
distancia separacion separada espaciamiento holgura espacio clearance distance spacing
inspeccion revision revisar verificacion inspection inspected
mantenimiento maintenance
proveedor fabricante suministrador supplier manufacturer vendor
anclaje fijacion anclar anchor
concreto hormigon concrete
tomacorriente enchufe outlet socket
interruptor breaker disyuntor
puesta_tierra pozo_tierra malla_tierra earthing grounding
presion pressure
temperatura temperature
velocidad speed velocity
garantia garantizar warranty
soldadura soldar welding
acero steel
ancho anchura width
largo longitud length
diametro diameter
potencia power
tension voltaje voltage
agua water
aire air
entrega entregable deliverable submittal
aprobacion aprobar approval
responsable encargado responsible
color colour
bomba pump
rociador aspersor sprinkler
pared muro wall
losa techo slab
piso suelo floor
intemperie exterior outdoor
multa penalidad penalizacion sancion penalty
atraso retraso demora delay
averia falla fallo desperfecto failure
fuga estanqueidad hermeticidad filtracion leakage leak
hidrostatica hidraulica hydrostatic hydrostatically
balanceo ajuste_balanceo balancing
capacitacion entrenamiento formacion training
repuesto recambio spare
planos_conforme_obra as_built asbuilt planos_record
epp equipo_proteccion_personal casco
pago pagar valorizacion payment
retener retienen retendra retencion
permiso autorizacion permit
almacenar almacenamiento guardar guardaran acopio storage
humedad humidity
grupo_electrogeno generador generator
refrigerante refrigerant
comunicacion protocolo_comunicacion protocolo
co monoxido_carbono
co2 dioxido_carbono
bms sistema_gestion_edificio scada
filtro filter
valvula valve
motor engine
anden plataforma platform
escalera stair
galvanizado galvanized
calibre gauge
trabajador personal operario obrero worker
frecuencia periodicidad frequency
rejilla grille
difusor diffuser
bandeja tray
alarma alarm
emergencia emergency
recepcion acceptance
costo precio cuesta monto presupuesto cost price
semanal semanalmente weekly
mensual mensualmente monthly
anual anualmente yearly
cerrar cierran cerraran cierre close
arrancar arranca arranque start
hitos hito milestone
frente delante front
atender acudir reparar reparacion repair
avisar notificar notificacion notify
manguera gabinete_contra_incendio hose
respaldo reserva backup standby
noche nocturno night
idioma espanol castellano ingles language
invertir reversible sentido_giro cambio_sentido reverse
mantener mantiene mantendra mantendran
m2 metro_cuadrado metros_cuadrados
m3 metro_cubico metros_cubicos
impermeable impermeabilizar impermeabilizante impermeabilizacion waterproofing
excavacion excavar zanja excavation
relleno rellenar backfill
compactacion compactar compaction
encofrado encofrar formwork
desencofrado desencofrar desmoldar stripping
fierro acero_refuerzo armadura varilla rebar
curado curar curing
cemento cement
grieta fisura rajadura crack
mortero grout
andamio scaffold
grua izaje izar crane lifting
plancha lamina chapa sheet
viga beam
columna pilar column
cimiento cimentacion zapata foundation
puerta door
ventana window
vidrio cristal glass
iluminacion luminaria lampara alumbrado lighting
bateria battery
canaleta conduit electroducto
camara camera cctv
desague drenaje sumidero alcantarillado drain drainage
inodoro sanitario urinario toilet
residuo desecho basura desmonte waste
seguro poliza insurance
contrato contractual contract
contratista ejecutor contractor
supervision supervisor inspector
plazo_entrega fecha_entrega
correa faja belt
rodamiento cojinete rodaje bearing
botiquin primeros_auxilios
simulacro evacuacion egress evacuation
polvo particulas dust
lluvia llover llueve lloviendo rain
slump asentamiento revenimiento
dosificacion proporcion mezcla mix
vaciado vaciar colado colar vertido pouring
mixer camion_mezclador planta_concreto
empalme traslape solape lap splice
vibracion vibration
sismo sismico terremoto seismic`;
export const SYNONYMS = GROUPS.split('\n').map((l) => l.trim().split(' ').map((w) => w.split('_')));

// ---------- Medidas ----------
const N = String.raw`(?<![\w.,])[±<>≤≥~]?\s?\d[\d.,/ ]*`;
const unit = (u) => new RegExp(`${N}\\s?(?:${u})(?![\\p{L}\\d])`, 'giu');
/** Cómo se escribe cada clase de medida. */
const UNITS = {
  largo: new RegExp(`${unit('mm|cm|m|metros?|mil[ií]metros?|cent[ií]metros?|pulgadas?|pulg|in|ft|pies|micras?|µm|mils?').source}|\\d[\\d/ -]*["”″]`, 'giu'),
  metros: unit('m|metros?'),
  temperatura: unit('°\\s?[CF]|ºC|grados(?: cent[ií]grados| celsius)?'),
  presion: unit('k?Pa|MPa|psi|bar|mca|kg\\/cm²|in\\.? ?w\\.?g\\.?|mm ?c\\.?a\\.?|veces'),
  velocidad: unit('m\\/s|mm\\/s|fpm|km\\/h'),
  caudal: unit('m³\\/[sh]|m3\\/[sh]|l\\/s|cfm|gpm|lpm|litros por (?:segundo|minuto)'),
  tension: unit('k?V(?:ac|dc)?|voltios|volts'),
  potencia: unit('k?W|MW|HP|CV|k?VA|BTU(?:\\/h)?|TR'),
  sonido: unit('dB ?\\(?A?\\)?|decibel(?:es|ios?)?'),
  electrica: unit('ohmios?|ohms?|Ω|MΩ|A|amperios'),
  esfuerzo: unit('MPa|kg\\/cm²|psi|kN|ohmios?|ohms?|Ω'),
  peso: unit('kg|toneladas?|t|lb|g\\/m²|kg\\/m³|kg\\/m²'),
  parte: unit('%|por ciento'),
  tiempo: new RegExp(`${unit('a[ñn]os?|mes(?:es)?|semanas?|d[ií]as?|horas?|h|min(?:utos?)?|seg(?:undos?)?|s|hours?|minutes?|days?|weeks?|months?|years?').source}|(?<!\\p{L})(?:un[oa]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce|quince|veinte|treinta|one|two|three|six) (?:a[ñn]os?|mes(?:es)?|semanas?|d[ií]as?|horas?|minutos?|segundos?|hours?|days?|weeks?|months?|years?)`, 'giu'),
  cada: /(?<!\p{L})cada\s+[\d.,]+\s?\p{L}+|(?<!\p{L})cada (?:dos|tres|seis|doce) \p{L}+|(?<!\p{L})(?:diari|semanal|quincenal|mensual|trimestral|semestral|anual)(?:[oa]|es|mente)*(?!\p{L})|(?<!\p{L})(?:daily|weekly|monthly|yearly|annually)|every \d+ \p{L}+/giu,
  fecha: /\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2} de \p{L}+(?: de \d{4})?|(?<!\p{L})mes \d+|(?<!\p{L})semana \d+|\d{1,2}:\d{2}/giu,
  dinero: /(?:S\/\.?|US\$|\$|€)\s?\d[\d.,]*|\d[\d.,]*\s?(?:soles|d[oó]lares|euros)/giu,
  color: /RAL ?\d{4}|(?<!\p{L})(?:blanc|negr|roj|amarill|plomiz|plom)[oa]s?(?!\p{L})|(?<!\p{L})(?:azul|verde|gris|naranja|celeste|marr[oó]n|red|blue|green|gr[ae]y|white|black|yellow)(?:es|s)?(?!\p{L})/giu,
  numero: /(?<![\w.,])\d[\d.,]*(?![\w])|(?<!\p{L})(?:dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce)(?!\p{L})/giu,
};
/** Estas esperan una medida, pero la medida sola no las sustituye: «24 meses» no tiene por qué ser la garantía. */
export const NAMED = /^(garantia|vibracion|humedad|pendiente|recubrimiento|hito|resistencia)/;
/** Palabra de la pregunta (raíz, sin tildes) → medidas que la contestan. */
const ASKS = [
  [/^(espesor|grosor|altura|cota|distancia|separacion|espaciamiento|ancho|anchura|largo|longitud|diametro|recubrimiento|deflexion|profundidad|micras?|milimetros?|espacio)/, ['largo']], [/^metros?$/, ['metros']],
  [/^(temperatura|grados)/, ['temperatura']], [/^presion/, ['presion']], [/^velocidad/, ['velocidad']], [/^(caudal|flujo)/, ['caudal']],
  [/^(voltaje|tension|voltios)/, ['tension']], [/^potencia/, ['potencia']], [/^(ruido|sonoro|decibel)/, ['sonido']], [/^(resistencia|ohm)/, ['esfuerzo']], [/^(corriente|amper)/, ['electrica']],
  [/^(peso|pesa|densidad)/, ['peso']], [/^(porcentaje|humedad|pendiente)/, ['parte']], [/^(vibracion)/, ['velocidad']],
  [/^(plazo|duracion|dura|duran|demora|demoran|tarda|tardan|tiempo|anticipacion|antelacion|dias?|horas?|meses|semanas?|anos|minutos?|segundos?|garantia)$/, ['tiempo']],
  [/^(frecuencia|periodicidad)/, ['cada']], [/^(horario|fecha|hito)/, ['fecha']], [/^(costo|cuesta|precio|monto|presupuesto|soles)/, ['dinero']], [/^colou?r(es)?$/, ['color']],
];

/**
 * Qué espera la pregunta: { kinds: [medidas], of: Map(palabra → sus medidas), define, focus: palabras
 * tras «qué», count: lo que se cuenta }. «¿Qué voltaje…?» espera voltios; «¿cada cuánto…?», una
 * frecuencia o una distancia; «¿cuánto…?» sin más, cualquier número.
 */
export function expects(question) {
  const t = fold(question);
  const of = new Map();
  // La primera que la nombre: en «horario para hacer ruido» se pregunta por el horario
  for (const w of t.match(/[a-z]+/g) || []) for (const [re, kinds] of ASKS) if (!of.size && re.test(w)) of.set(w, kinds);
  const count = t.match(/cuant[oa]s ([a-z]{4,})/)?.[1] || ''; // «¿cuántas copias…?»
  if (count && !of.has(count)) of.clear(); // «¿cuántas renovaciones por hora?» no pregunta por horas
  if (/resisten\w* (?:al |contra )?(?:el )?(?:fuego|incendio)/.test(t)) of.clear();
  let kinds = [...new Set([...of.values()].flat())];
  if (/cada cuant/.test(t)) kinds = /cada cuant[oa]s? metro/.test(t) ? ['metros'] : ['cada', 'metros'];
  else if (/(en|por) cuanto (tiempo )?|cuanto (tiempo|demora|tarda|dura)|con cuanta (anticipacion|antelacion)/.test(t)) kinds = ['tiempo'];
  else if (/cuanto aire/.test(t)) kinds = ['caudal'];
  else if (!kinds.length && (/^\W*(y |para |desde |hasta )?cuando/.test(t) || /cuándo/i.test(question))) kinds = ['fecha', 'tiempo'];
  else if (!kinds.length && /cuant[oa]/.test(t)) kinds = ['numero'];
  // «¿Qué es una UMA?», «¿qué significa CCM?»
  const define = /que (significa|es|son|quiere decir)\b|significado|definicion/.test(t);
  const focus = t.match(/(?:que|cual(?:es)?(?: es| son)?(?: el| la| los| las)?) ([a-z]{3,}(?: [a-z]{4,})?)/)?.[1].split(' ') || [];
  return { kinds, of, define, focus, count };
}
/** Medidas de esas clases en un texto: [[inicio, fin]]. */
export function measures(text, kinds) {
  const out = [];
  for (const k of kinds) for (const m of text.matchAll(UNITS[k])) out.push([m.index + (m[0].length - m[0].trimStart().length), m.index + m[0].trimEnd().length]);
  return out;
}
