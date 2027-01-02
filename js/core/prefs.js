// Preferencias del usuario (configuración de la app, no de los proyectos):
// calidad de fotos, flash, herramienta de anotación, barra del visor, nombre, horario de avisos y de la copia.
//
// - Se pueden exportar/importar como un objeto (`exportPrefs` / `importPrefs`).
// - Con servidor (modo equipo) se guardan en la cuenta y se aplican al iniciar sesión en otro dispositivo (`startPrefsSync`).
// - Sin servidor viajan dentro de la copia de seguridad y se aplican al restaurarla.
// - `resetPrefs` deja la app como recién instalada sin tocar los datos de los proyectos.

import { applyTheme } from './theme.js';
import { logError } from './errors.js';

/** Claves de localStorage que son preferencias del usuario (se sincronizan). */
const SYNCED = {
  theme: 'obraplan.apariencia',
  colors: 'obraplan.colores',
  darkColors: 'obraplan.coloresOscuro',
  photoQuality: 'obraplan.photoQuality',
  photoStamp: 'obraplan.photoStamp',
  syncWifiOnly: 'obraplan.syncWifiOnly',
  equipCats: 'obraplan.equipCats',
  equipStatus: 'obraplan.equipStatus',
  flashMode: 'obraplan.flashMode',
  markupTool: 'obraplan.markup',
  markupsVisible: 'obraplan.markupsVisible',
  hiddenMarkupColors: 'obraplan.hiddenMarkupColors',
  tutorialsSeen: 'obraplan.tutorialsSeen',
  railCollapsed: 'obraplan.railCollapsed',
  userName: 'obraplan.user',
  userProfile: 'obraplan.profile',
};
/** Propias de este dispositivo (no se sincronizan, pero se borran al restablecer). */
const DEVICE_ONLY = ['obraplan.cameraId', 'obraplan.cameraCaps', 'obraplan.driveBackup', 'obraplan.prefsAt'];
const BACKUP_KEY = 'obraplan.driveBackup';
const STAMP_KEY = 'obraplan.prefsAt';

const ls = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      if (v == null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      /* sin almacenamiento */
    }
  },
};
const R = () => self.ObraReminders; // cargado por reminders.js

/** Todas las preferencias sincronizables, como un objeto. */
export async function exportPrefs() {
  const local = Object.fromEntries(Object.entries(SYNCED).map(([name, key]) => [name, ls.get(key)]));
  let backup = null;
  try {
    // Con los valores por defecto de backupstate.js: así no «cambian» las preferencias la primera vez que se guarda ese estado
    // (la copia acumulativa lo contaría como un cambio, nº 210)
    const b = JSON.parse(ls.get(BACKUP_KEY) || '{}') || {};
    backup = { hour: b.hour ?? 21, minute: b.minute ?? 0, enabled: b.enabled ?? true };
  } catch {
    /* sin datos */
  }
  let reminders = null;
  try {
    const r = await R()?.getConfig();
    if (r) reminders = { start: r.start, end: r.end, saturday: r.saturday, sunday: r.sunday, onlyMine: r.onlyMine };
  } catch {
    /* sin Cache API */
  }
  return { version: 1, local, backup, reminders, updatedAt: Number(ls.get(STAMP_KEY)) || 0 };
}

/** Aplica unas preferencias (de la cuenta o de una copia). */
export async function importPrefs(p) {
  if (!p || p.version !== 1) return false;
  for (const [name, key] of Object.entries(SYNCED)) if (name in (p.local || {})) ls.set(key, p.local[name]);
  if (p.backup) {
    let b = {};
    try {
      b = JSON.parse(ls.get(BACKUP_KEY) || '{}');
    } catch {
      /* nada */
    }
    ls.set(BACKUP_KEY, JSON.stringify({ ...b, ...p.backup }));
  }
  if (p.reminders && R()) {
    try {
      await R().setConfig({ ...(await R().getConfig()), ...p.reminders });
    } catch {
      /* sin Cache API */
    }
  }
  ls.set(STAMP_KEY, String(p.updatedAt || Date.now()));
  applyTheme();
  lastSent = await fingerprint();
  return true;
}

/** Deja la configuración como en una instalación nueva. Los proyectos, planos, fotos y tareas no se tocan. */
export async function resetPrefs() {
  for (const key of [...Object.values(SYNCED), ...DEVICE_ONLY]) ls.set(key, null);
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('obraplan.') && k !== 'obraplan.started') sessionStorage.removeItem(k);
  } catch {
    /* sin sessionStorage */
  }
  if (R()) {
    try {
      await R().setConfig({ ...R().DEFAULTS });
    } catch {
      /* sin Cache API */
    }
  }
  try {
    await caches.delete('obraplan-theme'); // colores del manifiesto (barra de Android)
  } catch {
    /* sin Cache API */
  }
  ls.set(STAMP_KEY, String(Date.now())); // así el valor por defecto también llega a la cuenta
  applyTheme();
}

// ---------- Sincronización con la cuenta (modo equipo) ----------
let lastSent = null;
// Sesión cerrada mientras se guardaban: no es un fallo, se guardan al volver a entrar (nº 284)
const pushFailed = (err) => err?.status !== 401 && logError('Preferencias: subir')(err);
const fingerprint = async () => {
  const { updatedAt, ...rest } = await exportPrefs();
  return JSON.stringify(rest);
};

/**
 * `api(path, opts)` es la función de llamada al servidor (sync.js). `remote` = preferencias de la cuenta (o null).
 * Si las de la cuenta son más recientes, se aplican aquí; después, cada cambio local se guarda en la cuenta.
 */
export async function startPrefsSync(api, remote) {
  const localAt = Number(ls.get(STAMP_KEY)) || 0;
  if (remote?.updatedAt > localAt) await importPrefs(remote);
  lastSent = await fingerprint();
  if (!remote || localAt > (remote.updatedAt || 0)) push(api).catch(pushFailed);
  const check = async () => {
    const fp = await fingerprint();
    if (fp === lastSent) return;
    ls.set(STAMP_KEY, String(Date.now()));
    push(api).catch(pushFailed);
  };
  setInterval(check, 5000);
  document.addEventListener('visibilitychange', () => document.hidden && check());
}
async function push(api) {
  const prefs = await exportPrefs();
  if (!prefs.updatedAt) prefs.updatedAt = Date.now();
  await api('/me/prefs', { method: 'PUT', body: { prefs } });
  lastSent = await fingerprint();
}
