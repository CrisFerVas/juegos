// Estado de las copias de seguridad en este dispositivo: si se hacen solas, a qué hora y cuándo fue la última. La clave conserva su
// nombre antiguo (nº 60). La copia en Google Drive que había aquí se quitó en el nº 247 (código en el historial de git, v252).
const STATE_KEY = 'obraplan.driveBackup';

export const backupState = () => {
  const base = { hour: 21, minute: 0, enabled: true, device: true };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(STATE_KEY) || '{}') };
  } catch {
    return base;
  }
};
export const setBackupState = (patch) => {
  const s = { ...backupState(), ...patch };
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(s));
  } catch {
    /* sin almacenamiento */
  }
  return s;
};

/** Tipo de conexión: 'wifi', 'cellular' (datos móviles) o '' si el navegador no lo dice. */
export function connectionType() {
  const c = navigator.connection;
  if (!c) return '';
  if (c.type === 'wifi' || c.type === 'ethernet') return 'wifi';
  if (c.type === 'cellular') return 'cellular';
  return '';
}

export const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
