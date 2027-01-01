// Examen del buscador de Especificaciones (nº 290): un EDI inventado, con los rodeos y repeticiones de los de verdad, una norma y una
// especificación en inglés, y preguntas como las haría alguien en obra. Cada una dice el párrafo que la responde y el dato que debe verse.
// `EXAM` se usó para ajustar el buscador; `CONTROL` se escribió después: mide si acierta con preguntas que no conocía.

const parse = (name, text) => {
  let h = '';
  const passages = [];
  for (const block of text.trim().split(/\n\n+/)) {
    if (block.startsWith('## ')) h = block.slice(3);
    else {
      const [, id, t] = block.match(/^\[(\w+)\]\s*([\s\S]+)$/);
      passages.push({ id, p: 1 + (passages.length >> 2), h, t });
    }
  }
  return { spec: { id: name, fileId: name, name, folder: '' }, passages };
};

const EDI = parse('EDI Ventilación Estación 5.pdf', `
## 1.1 Objeto del documento

[objeto] El presente Estudio Definitivo de Ingeniería define el sistema de ventilación y climatización de la Estación 5, incluidos andenes, vestíbulo, cuartos técnicos y rutas de evacuación.

## 1.2 Documentos de referencia

[refs] Son de aplicación las ediciones vigentes de NFPA 130, NFPA 90A, SMACNA, ASHRAE 62.1 y el Reglamento Nacional de Edificaciones. En caso de discrepancia entre documentos prevalecerá el requisito más exigente.

## 1.3 Abreviaturas

[abrev] UMA: unidad manejadora de aire. VE: ventilador de extracción. VI: ventilador de inyección. CCM: centro de control de motores. TAB: pruebas, ajuste y balanceo. BMS: sistema de gestión del edificio.

## 2.1 Condiciones exteriores de diseño

[cext] Para Lima se adoptan 29 °C de bulbo seco y 24 °C de bulbo húmedo en verano, y 14 °C en invierno.

## 2.2 Condiciones interiores

[cint] En oficinas y boleterías la temperatura será de 24 °C con una tolerancia de ±2 °C y humedad relativa entre 40 % y 60 %. En los cuartos de comunicaciones se mantendrán 22 °C de forma permanente.

[cintand] En andenes y vestíbulo no se controla la temperatura; se admite un máximo de 5 °C por encima de la exterior.

## 2.3 Renovaciones de aire

[renov] Los baños tendrán 15 renovaciones por hora en extracción. El cuarto de baterías tendrá 12 renovaciones por hora, con extracción continua para evitar la acumulación de hidrógeno. Los depósitos tendrán 6 renovaciones por hora.

## 2.4 Ocupación

[ocup] Se considera una ocupación de 2 personas por metro cuadrado en andén en hora punta y 10 litros por segundo de aire exterior por persona en oficinas.

## 3.1 Ventiladores de emergencia

[vemer] Los ventiladores de emergencia serán axiales, reversibles y capaces de trabajar con aire a 250 °C durante una hora. Cada uno moverá 60 m³/s contra 1200 Pa de presión total.

[vemer2] En caso de incendio los ventiladores de emergencia alcanzarán su velocidad nominal en menos de 60 segundos desde la orden, y el cambio de sentido se completará en 90 segundos.

[vemer3] Los ventiladores de emergencia se suministrarán con silenciadores a ambos lados y juntas flexibles aptas para la misma temperatura del ventilador.

## 3.2 Ventiladores de extracción de baños

[vban] Los ventiladores de baños serán centrífugos en línea, con motor de 220 V monofásico y compuerta antirretorno. Funcionarán enclavados con la iluminación del local.

## 3.3 Unidades manejadoras de aire

[uma] Las unidades manejadoras de aire tendrán panel doble de 50 mm con espuma inyectada, bandeja de condensados de acero inoxidable y variador de frecuencia en el ventilador de impulsión.

[umafil] Cada unidad manejadora llevará prefiltro MERV 8 y filtro final MERV 13. Los filtros se cambiarán cuando la caída de presión alcance 250 Pa o, como máximo, cada seis meses.

## 3.4 Equipos de expansión directa

[split] Los cuartos eléctricos se climatizarán con equipos partidos de expansión directa en configuración N+1, con refrigerante R-410A o de menor potencial de calentamiento.

[splitub] Las unidades condensadoras se ubicarán en la losa técnica del nivel -1, separadas al menos 80 cm de cualquier muro para permitir el mantenimiento.

## 4.1 Ductos de acero galvanizado

[dgalv] Los ductos rectangulares se fabricarán con plancha de acero galvanizado G90 según SMACNA. El calibre será 26 hasta 300 mm de lado mayor, 24 hasta 750 mm y 22 hasta 1350 mm.

[dvel] La velocidad del aire no excederá 7,5 m/s en los ramales ni 10 m/s en los troncales, para limitar el ruido y las pérdidas de carga.

## 4.2 Ductos de extracción de humos

[dhumo] Los ductos de extracción de humos serán de plancha negra de 2 mm soldada en continuo y resistirán dos horas al fuego. No se aceptan uniones con cinta ni masilla en estos ductos.

## 4.3 Aislamiento térmico

[aisl] Los ductos de impulsión y retorno de aire acondicionado se aislarán con manta de lana de vidrio de 38 mm y 24 kg/m³, con barrera de vapor de foil de aluminio. Los ductos de extracción de aire no se aíslan.

[aislext] Cuando el ducto discurra a la intemperie, la manta será de 50 mm y se protegerá con una chaqueta de aluminio de 0,7 mm sellada contra la lluvia.

[aistub] Las tuberías de refrigerante se aislarán con espuma elastomérica de 19 mm en interiores y 25 mm en exteriores, con protección ultravioleta.

## 4.4 Soportería de ductos

[sop] Los ductos se colgarán con varilla roscada de 3/8" y perfil ranurado. La separación entre soportes no será mayor de 2,40 m en ductos de hasta 1000 mm y de 1,80 m en los mayores.

[sopsis] Cada 9 m se instalará un arriostre sísmico transversal y cada 18 m uno longitudinal, calculados para la aceleración del proyecto.

[anclas] Los anclajes a la losa serán de expansión, con certificación sísmica, y se perforarán sin cortar el acero de refuerzo. Antes de perforar se escaneará la losa.

## 4.5 Sellado de juntas

[sell] Todas las juntas transversales y longitudinales de los ductos se sellarán con sellador de base agua, clase de sellado A. La cinta de aluminio solo se admite como acabado del aislamiento.

## 4.6 Compuertas cortafuego

[cfuego] Se instalará una compuerta cortafuego en todo paso de ducto a través de muros o losas resistentes al fuego. Tendrán clasificación de 90 minutos, fusible de 72 °C y puerta de inspección de 300 x 300 mm.

[cmot] Las compuertas de humo serán motorizadas, con actuador de 24 V y retorno por resorte, y cerrarán por completo en menos de 15 segundos.

## 4.7 Rejillas y difusores

[rej] Las rejillas del andén serán de aluminio extruido, color gris RAL 7035, con aletas fijas a 45 grados. Los difusores de oficinas serán cuadrados de cuatro vías, en blanco.

## 5.1 Tuberías de condensado

[cond] El drenaje de condensados será de PVC de 1", con pendiente mínima del 1 % hacia el punto de descarga y sifón en cada equipo.

## 5.2 Tuberías de refrigerante

[refri] Las tuberías de refrigerante serán de cobre tipo L sin costura, unidas con soldadura de plata al 15 % y barrido de nitrógeno. La prueba se hará con nitrógeno a 500 psi durante 24 horas.

## 6.1 Alimentación eléctrica

[alim] Los equipos de ventilación de emergencia se alimentarán a 480 V, trifásico, 60 Hz, desde dos barras independientes con transferencia automática en menos de 10 segundos.

[cables] Los cables de fuerza de los equipos de emergencia serán libres de halógenos y resistentes al fuego durante dos horas. El resto de cables será LSZH de 90 °C.

## 6.2 Centros de control de motores

[ccm] Los centros de control de motores serán de ejecución NEMA 12, con barras de cobre, arrancadores suaves para motores de más de 30 kW y espacio libre del 20 % para ampliaciones.

[ccmub] Delante de cada tablero eléctrico quedará un espacio de trabajo libre de 1,20 m y el tablero se montará sobre una base de concreto de 10 cm.

## 6.3 Puesta a tierra

[tierra] La resistencia de la malla de puesta a tierra no superará 5 ohmios. Todas las masas metálicas de los equipos y los ductos se conectarán a ella.

## 6.4 Control y supervisión

[bms] Cada ventilador enviará al sistema de gestión del edificio su estado, falla, mando local o remoto, vibración y temperatura de rodamientos mediante protocolo Modbus TCP.

[sens] Se instalarán sensores de monóxido de carbono cada 30 m de túnel, a 1,5 m de altura. Con 50 ppm se activará la ventilación y con 100 ppm la alarma.

## 7.1 Nivel sonoro

[ruido] El ruido producido por la ventilación normal no superará 55 dBA en andenes y 45 dBA en oficinas. En emergencia se admiten hasta 85 dBA en la vía de evacuación para que se escuche la megafonía.

## 7.2 Vibraciones

[vibra] Los equipos rotativos se montarán sobre aisladores de resorte con 25 mm de deflexión estática. La vibración en rodamientos no excederá 4,5 mm/s.

## 8.1 Pruebas en fábrica

[fat] El contratista avisará con 30 días de antelación la fecha de las pruebas en fábrica para que la supervisión pueda asistir. Los gastos de viaje de dos inspectores corren por cuenta del contratista.

## 8.2 Prueba de estanqueidad de ductos

[fuga] Se ensayará el 100 % de los ductos de humo y el 25 % de los demás. La fuga máxima será del 3 % del caudal a la presión de ensayo, que se mantendrá 15 minutos. Si un tramo falla, se repara y se ensaya además otro 10 %.

## 8.3 Pruebas, ajuste y balanceo

[tab] El balanceo lo hará una empresa certificada por NEBB o AABC, ajena al instalador. Los caudales medidos deberán quedar entre el 95 % y el 110 % de los de proyecto.

## 8.4 Prueba de humo en caliente

[humocal] Antes de la puesta en servicio se hará una prueba de humo caliente en el andén, con presencia del cuerpo de bomberos, para comprobar la extracción.

## 9.1 Planos de taller

[planos] El contratista entregará los planos de taller en formato DWG y PDF. La supervisión dispone de 15 días calendario para revisarlos; no se fabricará nada sin su aprobación.

[asbuilt] Los planos conforme a obra se entregarán en los 30 días siguientes a la recepción provisional, en tres copias impresas y una digital.

## 9.2 Fichas técnicas y muestras

[fichas] Antes de comprar cualquier equipo se presentará su ficha técnica, curva de funcionamiento y certificado de origen. Se entregarán muestras de rejillas, aislamiento y pintura.

## 9.3 Manuales y capacitación

[manual] Se entregarán manuales de operación y mantenimiento en español y se dará una capacitación de 40 horas al personal del operador.

## 10.1 Almacenamiento en obra

[alm] Los ductos se guardarán bajo techo, sobre tacos de madera y con los extremos tapados con plástico. Los motores se girarán a mano cada 15 días hasta su montaje.

## 10.2 Horario de trabajo

[horario] Los trabajos ruidosos solo se permiten de 8:00 a 18:00 de lunes a viernes. El ingreso nocturno de materiales requiere permiso de la municipalidad con 72 horas de anticipación.

## 10.3 Seguridad y salud

[epp] Todo el personal usará casco, lentes, guantes, botas con punta de acero y chaleco reflectivo. Para trabajos a más de 1,80 m de altura es obligatorio el arnés de doble línea de vida.

[caliente] Los trabajos en caliente necesitan un permiso diario firmado por el prevencionista, extintor de 9 kg a menos de 2 m y un vigía hasta 30 minutos después de terminar.

## 11.1 Garantía

[garan] El contratista garantizará los equipos y la instalación durante 24 meses desde la recepción provisional, o 36 meses en el caso de los ventiladores de emergencia.

[averia] Durante ese periodo el contratista acudirá a reparar las averías en un máximo de 4 horas si afectan a la ventilación de emergencia y de 24 horas en los demás casos.

## 11.2 Repuestos

[repu] Se suministrarán repuestos para dos años: un motor de cada tipo, dos juegos de correas y rodamientos, y un 10 % de los filtros.

## 12.1 Penalidades

[penal] Por cada día de retraso en los hitos se aplicará una penalidad del 0,1 % del monto del contrato, con un tope del 10 %.

## 12.2 Forma de pago

[pago] Las valorizaciones serán mensuales y se pagarán a 30 días de su aprobación. Se retendrá un 5 % como fondo de garantía.

## 12.3 Hitos

[hitos] La instalación de ductos terminará en el mes 14, el montaje de ventiladores en el mes 16 y la puesta en marcha en el mes 20.

## 12.4 Recepción

[recep] La recepción provisional se firmará cuando no queden observaciones mayores. La definitiva, doce meses después.
`);

const PINT = parse('Norma interna de pintura.docx', `
## Preparación de superficie

[chorro] El acero se limpiará con chorro abrasivo al grado SSPC-SP10, casi blanco, y se imprimará antes de cuatro horas.

## Sistema de pintura

[capas] Una capa de imprimante rico en zinc de 75 micras, una intermedia epóxica de 125 micras y un acabado de poliuretano de 50 micras. El total será de 250 micras.

## Condiciones para pintar

[clima] No se pintará con humedad relativa superior al 85 % ni con la plancha a menos de 3 °C sobre el punto de rocío.

## Inspección

[adher] La adherencia se comprobará con el ensayo de tracción ASTM D4541, con un mínimo de 5 MPa, en un punto por cada 100 m².

## Identificación de tuberías

[colores] Agua contra incendios · Rojo RAL 3000\nAgua helada · Verde RAL 6024\nAire comprimido · Azul RAL 5015\nCondensado · Negro RAL 9005
`);

const FIRE = parse('Fire Protection Spec.pdf', `
## 2.1 Sprinkler system

[spk] Sprinklers shall be quick response type, K-5.6, with a temperature rating of 68 °C. Maximum spacing between sprinklers is 4.6 m.

## 2.2 Fire pumps

[pump] The electric fire pump shall deliver 1500 gpm at 150 psi. A diesel driven pump shall be provided as backup.

## 2.3 Standpipes

[stand] Hose connections shall be located every 30 m along the platform and at each stair landing.

## 2.4 Pipe material

[pipe] Fire protection piping shall be schedule 40 black steel, joined with grooved couplings. Galvanized pipe is not permitted in concealed spaces.

## 2.5 Testing

[hydro] Piping shall be hydrostatically tested at 200 psi for two hours without visible leakage.

## 2.6 Maintenance

[fmant] Fire pumps shall be run weekly for 30 minutes and inspected yearly by a certified technician.
`);

const CIVIL = parse('Especificaciones técnicas de estructuras.pdf', `
## 3.1 Concreto

[fc] El concreto de losas y vigas tendrá una resistencia a la compresión de 280 kg/cm² a los 28 días; el de columnas y muros, 350 kg/cm². El solado será de 100 kg/cm².

[slump] El asentamiento en obra estará entre 4" y 6". Se rechazará toda mezcla que lleve más de 90 minutos desde la salida de planta.

[probetas] Se moldearán seis probetas por cada 50 m³ o por cada día de vaciado. Dos se romperán a los 7 días, dos a los 28 y dos quedarán de testigo.

[vaciado] El vaciado se hará en capas de 40 cm vibradas, sin dejar caer la mezcla desde más de 1,50 m. No se vaciará con lluvia ni con más de 32 °C en la mezcla.

## 3.2 Curado

[curado] Las superficies se mantendrán húmedas al menos siete días, con yute o membrana química. En los muros se aplicará el curador apenas se retire el encofrado.

## 3.3 Encofrado

[desenc] Los costados de vigas y columnas se desencofrarán a las 24 horas. Los fondos de losa, a los 14 días o al llegar al 75 % de la resistencia de diseño.

## 3.4 Acero de refuerzo

[fy] El fierro corrugado será ASTM A615 grado 60, con límite de fluencia de 4200 kg/cm². No se permite enderezar ni soldar barras en obra.

[recub] El recubrimiento será de 7,5 cm en elementos vaciados contra el terreno, 4 cm en vigas y columnas y 2 cm en losas.

[traslape] Los empalmes por traslape de barras de 5/8" tendrán 70 cm y los de 3/4", 90 cm. No se empalmará más de la mitad de las barras en una misma sección.

## 4.1 Excavación

[talud] Las zanjas de más de 1,50 m de profundidad se entibarán o llevarán talud. El material excavado se dejará a no menos de 60 cm del borde.

[relleno] El relleno se compactará en capas de 20 cm al 95 % del Proctor modificado, con una prueba de densidad por cada 250 m².

[napa] Si aparece agua se bombeará de forma continua hasta terminar la cimentación, y el agua se llevará a un pozo de sedimentación.

## 5.1 Impermeabilización

[imper] Los muros enterrados recibirán dos manos de emulsión asfáltica y una membrana de 4 mm, con traslapes de 10 cm. Se probará con un tirante de agua durante 48 horas.

## 6.1 Residuos

[desm] El desmonte se retirará cada semana a un botadero autorizado, con su guía de remisión. No se quemará nada en obra.

## 7.1 Mampostería

[ladr] Los tabiques serán de ladrillo sílico calcáreo de 12 cm, asentado con mortero 1:4 y juntas de 1,5 cm. Se dejará una junta de tecnopor de 1" con las columnas.
`);

export const DOCS = [EDI, PINT, FIRE, CIVIL];

/** [pregunta, párrafos que la responden (ninguno: no está), dato que debe salir en lo citado] */
export const EXAM = [
  ['¿Cuántas renovaciones de aire necesita el cuarto de baterías?', 'renov', '12 renovaciones'],
  ['temperatura en las oficinas', 'cint', '24 °C'],
  ['¿a qué temperatura van los cuartos de comunicaciones?', 'cint', '22 °C'],
  ['¿Cuánto aire mueven los ventiladores de emergencia?', 'vemer', '60 m³/s'],
  ['¿En cuánto tiempo arranca un ventilador de emergencia?', 'vemer2', '60 segundos'],
  ['¿Qué filtros llevan las manejadoras?', 'umafil', 'MERV 13'],
  ['¿Cada cuánto se cambian los filtros?', 'umafil', 'seis meses'],
  ['espesor del aislamiento de ductos', 'aisl', '38 mm'],
  ['¿Qué espesor de aislamiento va a la intemperie?', 'aislext', '50 mm'],
  ['aislamiento de tuberías de refrigerante', 'aistub', '19 mm'],
  ['¿Cada cuántos metros van los colgadores de los ductos?', 'sop', '2,40 m'],
  ['separación de soportes', 'sop', '2,40 m'],
  ['¿Cada cuánto va el arriostre sísmico?', 'sopsis', '9 m'],
  ['¿Con qué se sellan las juntas de los ductos?', 'sell', 'base agua'],
  ['¿Dónde se ponen compuertas cortafuego?', 'cfuego', 'muros o losas'],
  ['¿De qué color son las rejillas del andén?', 'rej', 'RAL 7035'],
  ['pendiente del drenaje de condensado', 'cond', '1 %'],
  ['presión de prueba de las tuberías de refrigerante', 'refri', '500 psi'],
  ['¿Qué voltaje usan los ventiladores de emergencia?', 'alim', '480 V'],
  ['resistencia del pozo a tierra', 'tierra', '5 ohmios'],
  ['¿Cuál es el ruido máximo permitido en andenes?', 'ruido', '55 dBA'],
  ['¿Quién hace el balanceo?', 'tab', 'NEBB'],
  ['¿Qué porcentaje de ductos se prueba?', 'fuga', '25 %'],
  ['¿Cuánto demora la supervisión en revisar los planos?', 'planos', '15 días'],
  ['¿Cuándo se entregan los planos as built?', 'asbuilt', '30 días'],
  ['¿Cuánto dura la garantía de los equipos?', 'garan', '24 meses'],
  ['multa por atraso', 'penal', '0,1 %'],
  ['¿Cuándo se termina de instalar los ductos?', 'hitos', 'mes 14'],
  ['¿Qué EPP se usa?', 'epp', 'casco'],
  ['horario para hacer ruido', 'horario', '8:00'],
  ['¿Cuántas micras lleva la pintura en total?', 'capas', '250 micras'],
  ['color de la tubería de agua helada', 'colores', 'Verde'],
  ['¿Qué caudal tiene la bomba contra incendios?', 'pump', '1500 gpm'],
  ['separación entre rociadores', 'spk', '4.6 m'],
  ['¿Qué significa CCM?', 'abrev', 'centro de control de motores'],
  ['¿Cuántos ascensores hay?', '', ''],
  ['espesor del vidrio de las mamparas', '', ''],
  ['marca de las cámaras de seguridad', '', ''],
  ['¿Qué gas refrigerante se usa?', 'split', 'R-410A'],
  ['distancia de las condensadoras a la pared', 'splitub', '80 cm'],
  ['velocidad máxima del aire en los ramales', 'dvel', '7,5 m/s'],
  ['¿Qué calibre de plancha para un ducto de 500 mm?', 'dgalv', '24 hasta 750'],
  ['¿De qué material son los ductos de humo?', 'dhumo', 'plancha negra'],
  ['¿Se aíslan los ductos de extracción?', 'aisl', 'no se aíslan'],
  ['¿Qué tipo de anclajes se usan en la losa?', 'anclas', 'expansión'],
  ['¿Puedo sellar con cinta de aluminio?', 'sell', 'cinta de aluminio'],
  ['¿En cuánto cierran las compuertas de humo?', 'cmot', '15 segundos'],
  ['diámetro de la tubería de condensado', 'cond', '1"'],
  ['¿Qué cable se usa para los equipos de emergencia?', 'cables', 'libres de halógenos'],
  ['espacio libre frente a los tableros', 'ccmub', '1,20 m'],
  ['¿Cada cuánto van los sensores de CO?', 'sens', '30 m'],
  ['protocolo de comunicación con el BMS', 'bms', 'Modbus'],
  ['vibración admisible', 'vibra', '4,5 mm/s'],
  ['¿Con cuánta anticipación se avisa la prueba en fábrica?', 'fat', '30 días'],
  ['¿Cuánta fuga se permite en los ductos?', 'fuga', '3 %'],
  ['¿Qué pasa si falla la prueba de fugas?', 'fuga', 'otro 10 %'],
  ['¿Cuántas horas de capacitación?', 'manual', '40 horas'],
  ['¿Cómo se almacenan los ductos en obra?', 'alm', 'bajo techo'],
  ['¿Quién firma el permiso de trabajo en caliente?', 'caliente', 'prevencionista'],
  ['¿Desde qué altura es obligatorio el arnés?', 'epp', '1,80 m'],
  ['tiempo para atender una avería', 'averia', '4 horas'],
  ['repuestos que hay que entregar', 'repu', 'un motor de cada tipo'],
  ['¿Cada cuánto se paga la valorización?', 'pago', 'mensuales'],
  ['¿Cuánto retienen del pago?', 'pago', '5 %'],
  ['¿Cuándo es la puesta en marcha?', 'hitos', 'mes 20'],
  ['recepción definitiva', 'recep', 'doce meses'],
  ['¿Con cuánta humedad no se puede pintar?', 'clima', '85 %'],
  ['¿Cómo se prepara el acero antes de pintar?', 'chorro', 'chorro abrasivo'],
  ['presión de la prueba hidrostática', 'hydro', '200 psi'],
  ['¿Cada cuánto se prueba la bomba contra incendios?', 'fmant', 'weekly'],
  ['¿Se puede usar tubo galvanizado contra incendios?', 'pipe', 'not permitted'],
  ['¿Qué normas aplican?', 'refs', 'NFPA 130'],
  ['temperatura exterior de diseño', 'cext', '29 °C'],
  ['tipo de grass del jardín', '', ''],
  ['¿Cuánto cuesta el proyecto?', '', ''],
  ['contraseña del wifi', '', ''],
  ['¿Cuántas personas por m2 se calculan en el andén?', 'ocup', '2 personas'],
  ['aire exterior por persona', 'ocup', '10 litros'],
  ['¿Cuánto tardan los ventiladores en invertir el giro?', 'vemer2', '90 segundos'],
  ['¿Qué temperatura deben soportar los ventiladores de emergencia?', 'vemer', '250 °C'],
  ['motor de los extractores de baño', 'vban', '220 V'],
  ['¿De qué es la bandeja de condensados?', 'uma', 'acero inoxidable'],
  ['espesor de la plancha de los ductos de humos', 'dhumo', '2 mm'],
  ['resistencia al fuego de los ductos de humo', 'dhumo', 'dos horas'],
  ['velocidad del aire en los ductos troncales', 'dvel', '10 m/s'],
  ['¿Hay que escanear la losa antes de perforar?', 'anclas', 'escaneará'],
  ['clase de sellado', 'sell', 'clase de sellado A'],
  ['fusible de las compuertas', 'cfuego', '72 °C'],
  ['¿Con qué se sueldan los tubos de cobre?', 'refri', 'plata'],
  ['tiempo de la transferencia automática', 'alim', '10 segundos'],
  ['espacio de reserva en el CCM', 'ccm', '20 %'],
  ['alarma de monóxido', 'sens', '100 ppm'],
  ['decibeles en oficinas', 'ruido', '45 dBA'],
  ['¿Cuánto tiempo se mantiene la presión en el ensayo de ductos?', 'fuga', '15 minutos'],
  ['¿Qué caudal medido se acepta en el balanceo?', 'tab', '95 %'],
  ['¿Quién tiene que estar en la prueba de humo?', 'humocal', 'bomberos'],
  ['formato de los planos de taller', 'planos', 'DWG'],
  ['¿Cuántas copias impresas de los planos finales?', 'asbuilt', 'tres copias'],
  ['idioma de los manuales', 'manual', 'español'],
  ['permiso municipal para ingresar material de noche', 'horario', '72 horas'],
  ['¿Cuántos extintores o de qué peso en trabajos en caliente?', 'caliente', '9 kg'],
  ['garantia de los ventiladores de emergensia', 'garan', '36 meses'],
  ['tope de las penalidades', 'penal', 'tope del 10 %'],
  ['¿Cuándo se montan los ventiladores?', 'hitos', 'mes 16'],
  ['grado de limpieza del acero', 'chorro', 'SSPC-SP10'],
  ['¿Cuántas micras de zinc?', 'capas', '75 micras'],
  ['ensayo de adherencia', 'adher', 'ASTM D4541'],
  ['color de la tubería contra incendios', 'colores', 'Rojo'],
  ['¿A qué temperatura se activan los rociadores?', 'spk', '68 °C'],
  ['bomba diésel de respaldo', 'pump', 'diesel'],
  ['¿Cada cuánto van las mangueras en el andén?', 'stand', '30 m'],
  ['¿Cuántas paradas tiene el ascensor?', '', ''],
  ['sueldo del residente de obra', '', ''],
  ['código del tablero de iluminación', '', ''],
  ['¿Cuántos baños tiene la estación?', '', ''],
  ['capacidad del tanque cisterna', '', ''],
  ['¿Qué resistencia tiene el concreto de las columnas?', 'fc', '350 kg/cm²'],
  ['slump del concreto', 'slump', '4" y 6"'],
  ['¿Cuánto tiempo máximo puede pasar el mixer desde la planta?', 'slump', '90 minutos'],
  ['¿Cuántas probetas se sacan?', 'probetas', 'seis probetas'],
  ['¿Cuándo se rompen las probetas?', 'probetas', '7 días'],
  ['altura máxima para dejar caer la mezcla', 'vaciado', '1,50 m'],
  ['¿Se puede vaciar cuando llueve?', 'vaciado', 'lluvia'],
  ['¿Cuántos días se cura el concreto?', 'curado', 'siete días'],
  ['¿Cuándo se desencofran las losas?', 'desenc', '14 días'],
  ['tiempo para desencofrar columnas', 'desenc', '24 horas'],
  ['¿Qué grado de fierro se usa?', 'fy', 'grado 60'],
  ['¿Se pueden soldar las barras?', 'fy', 'soldar'],
  ['recubrimiento de las vigas', 'recub', '4 cm'],
  ['longitud de empalme de la varilla de 5/8', 'traslape', '70 cm'],
  ['profundidad desde la que hay que entibar', 'talud', '1,50 m'],
  ['distancia del material excavado al borde de la zanja', 'talud', '60 cm'],
  ['grado de compactación del relleno', 'relleno', '95 %'],
  ['¿Cada cuánto se hace la prueba de densidad?', 'relleno', '250 m²'],
  ['¿Qué se hace con el agua de la excavación?', 'napa', 'pozo'],
  ['espesor de la membrana impermeable', 'imper', '4 mm'],
  ['¿Cada cuánto se saca el desmonte?', 'desm', 'cada semana'],
  ['tipo de ladrillo de los tabiques', 'ladr', 'sílico'],
  ['proporción del mortero', 'ladr', '1:4'],
  ['marca del cemento', '', ''],
  ['¿Cuántos pisos tiene el edificio?', '', ''],
  ['color de las puertas', '', ''],
  ['proveedor del ladrillo', '', ''],
];

export const CONTROL = [
  ['¿Dónde se instalan los equipos exteriores de aire acondicionado?', 'splitub', 'losa técnica'],
  ['humedad relativa en boleterías', 'cint', '40 % y 60 %'],
  ['¿Cuántas renovaciones por hora en los baños?', 'renov', '15 renovaciones'],
  ['tamaño de la puerta de inspección de las compuertas', 'cfuego', '300 x 300'],
  ['inclinación de las aletas de las rejillas', 'rej', '45 grados'],
  ['¿Con qué frecuencia se giran los motores almacenados?', 'alm', '15 días'],
  ['voltaje del actuador de las compuertas motorizadas', 'cmot', '24 V'],
  ['soldadura de los ductos de humo', 'dhumo', 'soldada en continuo'],
  ['¿Cuál es el espacio libre para ampliaciones?', 'ccm', '20 %'],
  ['¿Quién paga el viaje de los inspectores?', 'fat', 'contratista'],
  ['muestras que debe presentar el contratista', 'fichas', 'muestras de rejillas'],
  ['¿Qué documento prevalece si hay discrepancia?', 'refs', 'más exigente'],
  ['densidad de la lana de vidrio', 'aisl', '24 kg/m³'],
  ['deflexión de los aisladores de resorte', 'vibra', '25 mm'],
  ['acabado de poliuretano', 'capas', '50 micras'],
  ['punto de rocío', 'clima', '3 °C'],
  ['¿Cada cuántos metros cuadrados se mide la adherencia?', 'adher', '100 m²'],
  ['presión de la bomba contra incendios', 'pump', '150 psi'],
  ['uniones de la tubería contra incendios', 'pipe', 'grooved'],
  ['¿A cuánto de altura van los sensores?', 'sens', '1,5 m'],
  ['temperatura máxima del concreto al vaciar', 'vaciado', '32 °C'],
  ['prueba de la membrana con agua', 'imper', '48 horas'],
  ['recubrimiento contra el terreno', 'recub', '7,5 cm'],
  ['espesor de los tabiques de ladrillo', 'ladr', '12 cm'],
  ['altura de la base de concreto de los tableros', 'ccmub', '10 cm'],
  ['potencia del grupo electrógeno', '', ''],
  ['¿Cuántas cámaras de seguridad se instalan?', '', ''],
  ['tipo de piso del vestíbulo', '', ''],
  ['horario del comedor', '', ''],
  ['diámetro de los pilotes', '', ''],
];
