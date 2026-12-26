// Contraseñas fáciles de adivinar (nº 267): son las primeras que prueba quien intenta entrar en cuentas ajenas. Se comprueba aquí, sin
// enviar nada a ningún servicio de fuera.
const COMMON = new Set(`password passw0rd password1 contraseña contrasena contraseña1 clave clavesegura micontraseña qwertyuiop qwerty123 qwerty12
1q2w3e4r 1q2w3e4r5t 1qaz2wsx q1w2e3r4 zaq12wsx asdfghjkl asdfghjk zxcvbnm iloveyou teamo teamomucho tequiero tequieromucho sunshine princess
princesa football baseball futbol futbolista superman batman spiderman pokemon dragon starwars letmein welcome welcome1 bienvenido bienvenidos
administrador administrator admin admin123 admin1234 root usuario usuario1 invitado secreto trustno1 monkey master michael jordan computer
computadora internet samsung android google facebook whatsapp motorola barcelona realmadrid alianzalima universitario cristal peru peru123 arequipa cusco
trujillo lima2024 lima2025 lima2026 colombia mexico argentina venezuela jesus jesucristo diosesamor dios esperanza estrella mariposa corazon alejandro
alejandra fernando daniela gabriela carolina valentina sebastian familia mifamilia abcd1234 abc12345 abc123456 a1b2c3d4 a123456 aa123456 changeme
cambiame temporal temporal1 prueba prueba123 test test1234 testtest planmark obraplan fieldwire construccion constructora ingeniero ingenieria
arquitecto arquitectura proyecto proyectos edificio cemento planos`.split(/\s+/));
const RUNS = ['01234567890123456789', '98765432109876543210', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjklñ', 'zxcvbnm'];

/** ¿Es de las que se adivinan enseguida? `own`: email y nombre de la persona. */
export function weakPassword(password, own = []) {
  const p = String(password).toLowerCase();
  const flat = p.replace(/[\s._-]/g, '');
  const letters = flat.replace(/[\d!@#$%&*?+¡¿]+$/, ''); // «password2026!» es «password»
  if (COMMON.has(flat) || COMMON.has(letters)) return true;
  if (new Set(flat).size <= 3) return true; // aaaaaaaa, 12121212
  if (RUNS.some((r) => r.includes(flat) || r.includes(letters) && letters.length >= 6)) return true;
  // Su propio email o nombre, con unas cifras detrás
  return own.flatMap((v) => [String(v || '').toLowerCase(), ...String(v || '').toLowerCase().split(/[@\s._-]+/)])
    .some((v) => v.length >= 4 && (flat === v || letters === v || letters === v.replace(/[\s._-]/g, '')));
}
