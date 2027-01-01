// Páginas públicas que piden la ley y Google Play (nº 269): política de privacidad, términos y cómo eliminar la cuenta, y el archivo que
// une la dirección web con la app de Android. Los datos de quien publica el servidor (nombre, correo…) van en variables de entorno, no
// en el repositorio, que es público. Los textos son un borrador basado en docs/seguridad/datos-personales.md: debe revisarlos un abogado.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const UPDATED = '28 de diciembre de 2026'; // cambiarla al tocar los textos

const STYLE = `:root{color-scheme:light dark;--bg:#f4f6f9;--card:#fff;--text:#1b2733;--muted:#5b6876;--bar:#0152f0;--link:#0b57b0;--border:#d9dfe7}
@media (prefers-color-scheme:dark){:root{--bg:#10161e;--card:#18212c;--text:#e6ebf1;--muted:#a3b0be;--link:#8fc1ff;--border:#2b3745}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-wrap:anywhere}
header{background:var(--bar);color:#fff;padding:14px 20px;display:flex;gap:10px;align-items:center;font-weight:600}header img{width:28px;height:28px}
main{max-width:760px;margin:20px auto;padding:22px;background:var(--card);border:1px solid var(--border);border-radius:14px}
h1{font-size:1.5rem;line-height:1.25;margin:0 0 6px}h2{font-size:1.1rem;margin:26px 0 6px}a{color:var(--link)}.muted{color:var(--muted);font-size:.92rem}
li{margin:4px 0}nav{margin-top:28px;padding-top:14px;border-top:1px solid var(--border);display:flex;flex-wrap:wrap;gap:6px 18px}
@media (max-width:800px){main{margin:0;border:0;border-radius:0}}`;

const page = (title, body) => `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} · PlanMark</title><link rel="icon" href="/icons/icon-64.png" /><style>${STYLE}</style></head>
<body><header><img src="/icons/icon-64.png" alt="" /> PlanMark</header>
<main><h1>${title}</h1><p class="muted">Última actualización: ${UPDATED}</p>
${body}
<nav><a href="/privacidad">Privacidad</a><a href="/terminos">Términos</a><a href="/eliminar-cuenta">Eliminar mi cuenta</a><a href="/">Abrir PlanMark</a></nav></main></body></html>`;

/** `legal`: { name, contact, address, place }. Devuelve { '/privacidad': html, … }. */
export function legalPages({ name = '', contact = '', address = '', place = '' } = {}) {
  const who = name ? `<strong>${esc(name)}</strong>` : 'quien gestiona este servidor';
  const mail = contact ? `<a href="mailto:${esc(contact)}">${esc(contact)}</a>` : 'el contacto de quien te invitó';
  const where = place ? ` Los datos se guardan en un servidor en ${esc(place)}${/per[uú]/i.test(place) ? '' : ', fuera del Perú'}.` : '';
  return {
    '/privacidad': page('Política de privacidad', `
<p>PlanMark es una aplicación para gestionar obras: planos, tareas, fotos y equipo. Esta página explica qué datos guarda, para qué y cómo borrarlos.</p>
<h2>Quién es el responsable</h2>
<p>De las cuentas de PlanMark, ${who}${address ? `, ${esc(address)}` : ''}. Contacto: ${mail}. Del contenido de cada obra (planos, fotos, tareas) es responsable
la persona o empresa que crea el proyecto; PlanMark lo guarda por encargo suyo.</p>
<h2>Qué datos se guardan y para qué</h2>
<ul>
<li><strong>Nombre y correo</strong>: para tu cuenta, firmar tus cambios y las invitaciones. Las demás personas de tus proyectos los ven.</li>
<li><strong>Contraseña</strong>: solo una huella que no permite conocerla.</li>
<li><strong>Dispositivos, fecha y dirección IP de los accesos</strong>: para proteger tu cuenta y avisarte de accesos nuevos.</li>
<li><strong>Lo que añades a los proyectos</strong>: planos, tareas, comentarios, fotos, vídeos, notas de voz, firmas y datos del equipo de obra.</li>
</ul>
<p>La cámara y el micrófono solo se usan cuando haces una foto, un vídeo o una nota de voz. La app no pide tu ubicación, no tiene publicidad ni
analítica, y <strong>no vende ni cede tus datos</strong>.</p>
<h2>Quién más los trata</h2>
<p>El proveedor de alojamiento, donde está el servidor, y el servicio de correo, que entrega los códigos y las invitaciones. Solo actúan por encargo.${where}</p>
<h2>Cómo se protegen</h2>
<p>La conexión va siempre cifrada (HTTPS), cada persona ve solo sus proyectos según su rol, y puedes activar la verificación en dos pasos en Mi cuenta.</p>
<h2>Cuánto tiempo</h2>
<p>Hasta que borres tu cuenta o el proyecto. Las sesiones caducan a los 30 días sin uso, la papelera se vacía a los 30 días y el registro de accesos se guarda 1 año. Lo
borrado puede seguir unos días en las copias de seguridad, hasta que se renuevan.</p>
<h2>Tus derechos</h2>
<p>Puedes ver y descargar tus datos (Mi cuenta › Descargar mis datos), corregirlos, <a href="/eliminar-cuenta">borrarlos</a> u oponerte a su uso escribiendo a
${mail}. En el Perú, si no quedas conforme, puedes reclamar ante la Autoridad Nacional de Protección de Datos Personales (Ley 29733).</p>
<h2>Menores</h2><p>PlanMark es una herramienta de trabajo y no está dirigida a menores de 18 años.</p>
<h2>Cambios</h2><p>Si esta política cambia, se publicará aquí con su fecha. Los cambios importantes se avisarán por correo o en la app.</p>`),
    '/terminos': page('Términos de uso', `
<p>Al crear una cuenta en PlanMark aceptas estas condiciones. El servicio lo ofrece ${who}. Contacto: ${mail}.</p>
<h2>Tu cuenta</h2><p>Usa datos verdaderos, guarda bien tu contraseña y avisa si alguien entra sin permiso. Debes ser mayor de 18 años.</p>
<h2>Tu contenido es tuyo</h2><p>Los planos, fotos y demás archivos siguen siendo de quien los sube. Solo se guardan y se muestran a las personas del proyecto. Sube únicamente lo que tengas
derecho a usar y pide permiso a las personas que salgan en las fotos cuando haga falta.</p>
<h2>Lo que no se puede hacer</h2><p>Usar PlanMark para algo ilegal, intentar entrar en cuentas o proyectos ajenos, subir programas dañinos o sobrecargar el servicio a propósito. Una cuenta que lo
haga puede cerrarse.</p>
<h2>Comprueba en obra</h2><p>Las mediciones, los metrados y el texto leído de los planos son una ayuda: dependen de la escala que pongas y de la calidad del archivo. Compruébalos antes de
comprar, fabricar o construir. PlanMark no sustituye a los planos aprobados ni al criterio del profesional responsable.</p>
<h2>Disponibilidad y copias</h2><p>Se trabaja para que el servicio esté siempre disponible y se hacen copias, pero puede haber interrupciones. Guarda tu propia copia de lo importante en ⚙ › Copia de
seguridad. Algunas funciones son de prueba (beta) y pueden cambiar.</p>
<h2>Dejar de usarlo</h2><p>Puedes descargar tus datos y <a href="/eliminar-cuenta">eliminar tu cuenta</a> cuando quieras.</p>
<h2>Ley aplicable</h2><p>La del Perú, sin perjuicio de los derechos que te dé la ley como consumidor.</p>`),
    '/eliminar-cuenta': page('Eliminar mi cuenta de PlanMark', `
<p>Puedes borrar tu cuenta y sus datos tú mismo, desde la app o desde esta web, sin instalar nada:</p>
<ol>
<li>Entra en <a href="/#/account">PlanMark › Mi cuenta</a> con tu correo y contraseña.</li>
<li>Baja hasta <strong>Eliminar la cuenta</strong> y pulsa <strong>Eliminar mi cuenta</strong>.</li>
<li>Escribe tu contraseña para confirmar.</li>
</ol>
<p>Si eres la única persona que administra un proyecto compartido, antes nombra a otra en Personas o elimina el proyecto.</p>
<p>¿No puedes entrar? Escribe a ${mail} desde el correo de la cuenta, con el asunto «Eliminar mi cuenta», y se borrará en un plazo máximo de 10 días hábiles.</p>
<h2>Qué se borra</h2>
<ul><li>Tu nombre, correo, contraseña, sesiones y registro de accesos.</li><li>Tus copias de seguridad en el servidor.</li>
<li>Los proyectos en los que solo estás tú, con sus planos y fotos.</li></ul>
<h2>Qué se conserva</h2>
<p>En los proyectos compartidos queda lo que aportaste (tareas, comentarios, fotos), porque pertenece a la obra. Lo borrado puede seguir unos días en las copias de seguridad del servidor,
hasta que se renuevan.</p>`),
  };
}

/** Digital Asset Links: sin él, la app de Play Store abre PlanMark con la barra del navegador. `prints`: huellas SHA-256 separadas por comas. */
export function assetLinks(pkg, prints) {
  const list = String(prints || '').toUpperCase().split(/[\s,]+/).filter(Boolean);
  if (!pkg || !list.length) return null;
  if (!/^[a-zA-Z]\w*(\.[a-zA-Z]\w*)+$/.test(pkg)) throw new Error('ANDROID_PAQUETE no es un nombre de paquete válido (p. ej. pe.planmark.app)');
  const bad = list.find((p) => !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(p));
  if (bad) throw new Error(`ANDROID_HUELLA: «${bad.slice(0, 20)}…» no es una huella SHA-256 (32 pares separados por «:»)`);
  return JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: list } }]);
}
