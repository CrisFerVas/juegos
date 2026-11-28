// Copia en Google Drive: tarjeta de Ajustes, aviso diario (tamaño + WiFi/datos) y programación.
import { esc, modal, toast, progressToast, confirmDialog, fmtDateTime } from './ui.js';
import {
  driveConfigured, backupState, setBackupState, connectDrive, disconnectDrive, estimateBackup, connectionType,
  runBackup, restoreBackup, backupDue, dayKey,
} from './drivebackup.js';

export const fmtBytes = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1073741824
  ? `${(n / 1048576).toLocaleString('es', { maximumFractionDigits: 1 })} MB` : `${(n / 1073741824).toLocaleString('es', { maximumFractionDigits: 2 })} GB`);
const pad = (n) => String(n).padStart(2, '0');
const NET = { wifi: '📶 Estás conectado por WiFi', cellular: '📱 Estás usando datos móviles', '': '🌐 No se pudo saber si usas WiFi o datos móviles' };

let running = false;
/** Hace la copia mostrando el avance en una notificación. */
export async function doBackup() {
  if (running) return toast('La copia de seguridad ya está en marcha', 'info');
  if (!navigator.onLine) return toast('Sin conexión: la copia se hará cuando vuelva la señal', 'warn');
  running = true;
  const pt = progressToast('Copia de seguridad en Google Drive', 'Preparando...');
  try {
    const r = await runBackup((msg, frac) => pt.update(msg, frac));
    pt.done(`${fmtBytes(r.bytes)} subidos · ${r.uploaded} archivo(s) nuevo(s)${r.deleted ? ` · ${r.deleted} eliminado(s)` : ''}`, 'Copia guardada en Drive');
    return true;
  } catch (err) {
    pt.fail(err.message || 'No se pudo completar la copia', 'La copia no se completó');
    return false;
  } finally {
    running = false;
  }
}

/** Aviso con el tamaño y el tipo de conexión; el usuario decide. */
export async function promptBackup({ manual = false } = {}) {
  const est = await estimateBackup();
  const net = connectionType();
  return new Promise((resolve) => {
    let decided = false;
    const { el, close } = modal({
      title: 'Copia de seguridad',
      sheet: true,
      body: `
        <div class="backup-prompt">
          <p class="backup-size"><strong>${fmtBytes(est.newBytes)}</strong><span>por subir a Google Drive</span></p>
          <p class="muted small">${est.newFiles ? `${est.newFiles} archivo(s) nuevo(s) (planos, fotos, videos) y los datos del día.` : 'Solo los datos del día: los archivos ya están en Drive.'}
            Copia completa en Drive: ${fmtBytes(est.totalBytes)}.</p>
          <p class="backup-net ${net}">${NET[net]}</p>
          ${net === 'cellular' && est.newBytes > 20 * 1048576 ? '<p class="small text-danger">Es bastante para datos móviles: quizá prefieras esperar a tener WiFi.</p>' : ''}
          <div class="backup-actions">
            <button type="button" class="btn btn-primary btn-block" data-act="now">Hacer copia ahora</button>
            ${net !== 'wifi' ? '<button type="button" class="btn btn-block" data-act="wifi">Esperar a tener WiFi</button>' : ''}
            ${manual ? '' : '<button type="button" class="btn btn-block" data-act="skip">Hoy no</button>'}
          </div>
        </div>`,
    });
    el.querySelectorAll('[data-act]').forEach((b) =>
      b.addEventListener('click', async () => {
        decided = true;
        const act = b.dataset.act;
        close();
        if (act === 'now') resolve(await doBackup());
        else if (act === 'wifi') {
          setBackupState({ waitWifi: dayKey() });
          toast(navigator.connection ? 'Te avisaré en cuanto tengas WiFi' : 'Te lo vuelvo a preguntar dentro de una hora', 'info');
          if (!navigator.connection) setBackupState({ snoozeUntil: Date.now() + 3600_000 });
          resolve(false);
        } else {
          setBackupState({ skipDay: dayKey() });
          toast('Hoy no se hará la copia. Mañana te vuelvo a preguntar.', 'info');
          resolve(false);
        }
      })
    );
    // Si se cierra sin elegir, se vuelve a preguntar en una hora
    const obs = new MutationObserver(() => {
      if (!el.isConnected) {
        obs.disconnect();
        if (!decided) {
          setBackupState({ snoozeUntil: Date.now() + 3600_000 });
          resolve(false);
        }
      }
    });
    obs.observe(document.getElementById('modal-root'), { childList: true });
  });
}

// ---------- Programación diaria ----------
let timer = null;
let prompting = false;
async function check() {
  if (prompting || running || !backupDue()) return;
  const st = backupState();
  const today = dayKey();
  // «Esperar a tener WiFi»: solo se vuelve a preguntar con WiFi
  if (st.waitWifi === today && navigator.connection && connectionType() !== 'wifi') return;
  if (document.hidden) {
    // App en segundo plano: aviso del sistema (una vez al día) para que la abra
    if (st.notifiedDay !== today && 'Notification' in window && Notification.permission === 'granted') {
      setBackupState({ notifiedDay: today });
      const est = await estimateBackup().catch(() => null);
      const reg = await navigator.serviceWorker?.getRegistration().catch(() => null);
      reg?.showNotification('Copia de seguridad de ObraPlan', {
        body: `Toca para guardar tu copia en Google Drive${est ? ` (${fmtBytes(est.newBytes)})` : ''}.`,
        tag: 'obraplan-backup',
        data: { url: location.href.split('#')[0] + '#/' },
      });
    }
    return;
  }
  // No interrumpir si hay algo abierto encima (diálogos, cámara, editor...) o se está escribiendo
  if (document.querySelector('#modal-root > *, .camera, .photo-editor') || document.activeElement?.matches('input, textarea, select')) return;
  prompting = true;
  try {
    await promptBackup();
  } finally {
    prompting = false;
  }
}
export function startBackupScheduler() {
  if (!driveConfigured() || timer) return;
  timer = setInterval(check, 60_000);
  setTimeout(check, 4000); // al abrir la app (si ya pasó la hora y no se hizo hoy)
  document.addEventListener('visibilitychange', () => !document.hidden && setTimeout(check, 1500));
  navigator.connection?.addEventListener?.('change', () => setTimeout(check, 1500));
}

// ---------- Ajustes ----------
export function renderBackupCard(box) {
  if (!driveConfigured()) {
    box.innerHTML = `
      <p class="muted small">Copia diaria e incremental en una carpeta de tu Google Drive. Para activarla falta registrar la app en
      Google Cloud (ID de cliente de OAuth). Cuando lo tengas, se activa aquí.</p>`;
    return;
  }
  const st = backupState();
  box.innerHTML = `
    ${st.connected ? `
      <p class="small">✅ Conectado a Google Drive · carpeta <strong>ObraPlan - Copia de seguridad</strong></p>
      <p class="muted small">${st.lastBackup ? `Última copia: ${esc(fmtDateTime(st.lastBackup))} (${fmtBytes(st.lastBytes || 0)} subidos)` : 'Aún no se ha hecho ninguna copia.'}</p>
      <label class="check-label"><input type="checkbox" id="bk-enabled" ${st.enabled ? 'checked' : ''} /> Preguntar cada día a las</label>
      <input type="time" id="bk-time" value="${pad(st.hour)}:${pad(st.minute)}" style="max-width:130px;margin:6px 0 10px" />
      <div class="row-gap">
        <button type="button" class="btn btn-primary btn-sm" id="bk-now">Hacer copia ahora</button>
        <button type="button" class="btn btn-sm" id="bk-restore">Restaurar desde Drive</button>
        <button type="button" class="btn btn-sm" id="bk-off">Desconectar</button>
      </div>
      <p class="muted small" style="margin-top:8px">Solo se suben los archivos nuevos y se quitan de Drive los que borres. Antes de cada copia verás su tamaño y si estás con WiFi o datos.</p>` : `
      <p class="muted small">Guarda cada día una copia de todos tus proyectos (planos, fotos, videos, anotaciones, tareas y partes) en una
      carpeta de tu Google Drive. La app solo puede ver los archivos que ella crea.</p>
      <button type="button" class="btn btn-primary btn-sm" id="bk-connect">Conectar Google Drive</button>`}`;

  box.querySelector('#bk-connect')?.addEventListener('click', async () => {
    try {
      await connectDrive();
      toast('Google Drive conectado', 'ok');
      renderBackupCard(box);
      startBackupScheduler();
      await promptBackup({ manual: true });
      renderBackupCard(box);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  box.querySelector('#bk-enabled')?.addEventListener('change', (e) => setBackupState({ enabled: e.target.checked }));
  box.querySelector('#bk-time')?.addEventListener('change', (e) => {
    const [h, m] = e.target.value.split(':').map(Number);
    if (Number.isFinite(h)) setBackupState({ hour: h, minute: m || 0, skipDay: '', snoozeUntil: 0 });
    toast(`Te preguntaré cada día a las ${e.target.value}`, 'ok');
  });
  box.querySelector('#bk-now')?.addEventListener('click', async () => {
    await promptBackup({ manual: true });
    renderBackupCard(box);
  });
  box.querySelector('#bk-restore')?.addEventListener('click', async () => {
    if (!(await confirmDialog('¿Restaurar la copia de Google Drive en este teléfono? Se añadirán los proyectos de la copia y se actualizará lo que ya exista con la versión de Drive.', { okLabel: 'Restaurar', danger: false }))) return;
    const pt = progressToast('Restaurando desde Google Drive', 'Preparando...');
    try {
      const r = await restoreBackup((msg, frac) => pt.update(msg, frac));
      pt.done(`${r.projects} proyecto(s) y ${r.files} archivo(s) · copia del ${new Date(r.date).toLocaleString('es')}`, 'Copia restaurada');
      setTimeout(() => location.reload(), 1500);
    } catch (err) {
      pt.fail(err.message, 'No se pudo restaurar');
    }
  });
  box.querySelector('#bk-off')?.addEventListener('click', async () => {
    if (!(await confirmDialog('¿Desconectar Google Drive? La copia que ya está en Drive no se borra.', { okLabel: 'Desconectar', danger: false }))) return;
    disconnectDrive();
    renderBackupCard(box);
  });
}
