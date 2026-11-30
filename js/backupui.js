// Copias de seguridad: en el dispositivo (.zip en Descargas o en una carpeta elegida) y en Google Drive (incremental).
// Tarjeta de configuración, aviso diario (tamaño + WiFi/datos) y programación.
import { logError } from './errors.js';
import { esc, modal, toast, progressToast, confirmDialog, fmtDateTime, pickFiles } from './ui.js';
import {
  driveConfigured, driveReady, backupState, setBackupState, connectDrive, disconnectDrive, estimateBackup, connectionType,
  runBackup, restoreBackup, backupDue, dayKey,
} from './drivebackup.js';
import { canPickFolder, savedFolder, chooseFolder, forgetFolder, estimateDeviceBackup, saveToDevice, restoreFromZip, FIXED_NAME } from './devicebackup.js';

export const fmtBytes = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1073741824
  ? `${(n / 1048576).toLocaleString('es', { maximumFractionDigits: 1 })} MB` : `${(n / 1073741824).toLocaleString('es', { maximumFractionDigits: 2 })} GB`);
const pad = (n) => String(n).padStart(2, '0');
const NET = { wifi: '📶 Estás conectado por WiFi', cellular: '📱 Estás usando datos móviles', '': '🌐 No se pudo saber si usas WiFi o datos móviles' };
const ICON_PHONE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>';
const ICON_CLOUD = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 8.5a4 4 0 0 1-.5 9.5z"/></svg>';

/** Destinos activos de la copia diaria. */
const targets = () => ({ device: !!backupState().device, drive: driveReady() });

let running = false;
/** Copia en el teléfono. */
export async function doDeviceBackup() {
  const pt = progressToast('Copia en el dispositivo', 'Preparando...');
  try {
    const r = await saveToDevice({ ask: true, onProgress: (m, f) => pt.update(m, f) });
    setBackupState({ lastDevice: Date.now(), lastDeviceBytes: r.bytes, lastDeviceWhere: r.where, lastDay: dayKey() });
    pt.done(`${fmtBytes(r.bytes)} · ${r.where === 'Descargas' ? `Descargas › ${r.name}` : `carpeta «${r.where}» › ${r.name}`}`, 'Copia guardada en el dispositivo');
    return true;
  } catch (err) {
    if (err?.name === 'AbortError') pt.close();
    else logError('Copia en el dispositivo')(err), pt.fail(err.message || 'No se pudo guardar la copia', 'La copia no se completó');
    return false;
  }
}
/** Copia en Google Drive (incremental). */
export async function doBackup() {
  if (!navigator.onLine) return toast('Sin conexión: la copia de Drive se hará cuando vuelva la señal', 'warn'), false;
  const pt = progressToast('Copia de seguridad en Google Drive', 'Preparando...');
  try {
    const r = await runBackup((msg, frac) => pt.update(msg, frac));
    pt.done(`${fmtBytes(r.bytes)} subidos · ${r.uploaded} archivo(s) nuevo(s)${r.deleted ? ` · ${r.deleted} eliminado(s)` : ''}`, 'Copia guardada en Drive');
    return true;
  } catch (err) {
    logError('Copia en Google Drive')(err);
    pt.fail(err.message || 'No se pudo completar la copia', 'La copia no se completó');
    return false;
  }
}
/** Hace la copia en los destinos indicados. */
async function runTargets(t) {
  if (running) return toast('La copia de seguridad ya está en marcha', 'info'), false;
  running = true;
  try {
    let ok = true;
    if (t.device) ok = (await doDeviceBackup()) && ok;
    if (t.drive) {
      const up = await doBackup();
      if (up) setBackupState({ waitWifi: '' });
      ok = up && ok;
    }
    return ok;
  } finally {
    running = false;
  }
}

/** Aviso con el tamaño (y, si se sube a Drive, el tipo de conexión); el usuario decide. */
export async function promptBackup({ manual = false, only = null } = {}) {
  const t = only || targets();
  if (!t.device && !t.drive) return toast('Activa algún destino para la copia', 'warn'), false;
  const [dev, drv, folder] = await Promise.all([
    t.device ? estimateDeviceBackup() : null,
    t.drive ? estimateBackup() : null,
    t.device && canPickFolder() ? savedFolder() : null,
  ]);
  const net = connectionType();
  const big = (dev?.bytes || 0) + (drv?.newBytes || 0);
  return new Promise((resolve) => {
    let decided = false;
    const { el, close } = modal({
      title: 'Copia de seguridad',
      sheet: true,
      body: `
        <div class="backup-prompt">
          <p class="backup-size"><strong>${fmtBytes(big)}</strong><span>${t.device && t.drive ? 'en total' : t.device ? 'tamaño de la copia' : 'por subir a Google Drive'}</span></p>
          ${t.device ? `<div class="backup-dest">${ICON_PHONE}<span><strong>En el dispositivo · ${fmtBytes(dev.bytes)}</strong>
            <small>${folder ? `Carpeta «${esc(folder.name)}» (reemplaza la copia anterior)` : 'Carpeta Descargas'} · no gasta datos</small></span></div>` : ''}
          ${t.drive ? `<div class="backup-dest">${ICON_CLOUD}<span><strong>Google Drive · ${fmtBytes(drv.newBytes)} por subir</strong>
            <small>${drv.newFiles ? `${drv.newFiles} archivo(s) nuevo(s) y los datos del día` : 'Solo los datos del día'} · copia completa ${fmtBytes(drv.totalBytes)}</small></span></div>
            <p class="backup-net ${net}">${NET[net]}</p>
            ${net === 'cellular' && drv.newBytes > 20 * 1048576 ? '<p class="small text-danger">Es bastante para datos móviles: quizá prefieras esperar a tener WiFi.</p>' : ''}` : ''}
          <div class="backup-actions">
            <button type="button" class="btn btn-primary btn-block" data-act="now">Hacer copia ahora</button>
            ${t.drive && net !== 'wifi' ? `<button type="button" class="btn btn-block" data-act="wifi">${t.device ? 'Guardar en el dispositivo y subir a Drive con WiFi' : 'Esperar a tener WiFi'}</button>` : ''}
            ${manual ? '' : '<button type="button" class="btn btn-block" data-act="skip">Hoy no</button>'}
          </div>
        </div>`,
    });
    el.querySelectorAll('[data-act]').forEach((b) =>
      b.addEventListener('click', async () => {
        decided = true;
        const act = b.dataset.act;
        close();
        if (act === 'now') resolve(await runTargets(t));
        else if (act === 'wifi') {
          if (t.device) await runTargets({ device: true, drive: false });
          setBackupState({ waitWifi: dayKey() });
          toast(navigator.connection ? 'Subiré la copia a Drive en cuanto tengas WiFi' : 'Te lo vuelvo a preguntar dentro de una hora', 'info');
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
          if (!manual) setBackupState({ snoozeUntil: Date.now() + 3600_000 });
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
  if (prompting || running) return;
  const st = backupState();
  const today = dayKey();
  // «Esperar a tener WiFi»: lo de Drive se pregunta al tener WiFi (lo del dispositivo ya se hizo)
  if (st.waitWifi === today && driveReady()) {
    if (navigator.connection && connectionType() !== 'wifi') return;
    if (driveReady() && !document.hidden && !document.querySelector('#modal-root > *')) {
      prompting = true;
      try {
        await promptBackup({ only: { device: false, drive: true } });
      } finally {
        prompting = false;
      }
    }
    return;
  }
  if (!backupDue()) return;
  if (document.hidden) {
    // App en segundo plano: aviso del sistema (una vez al día) para que la abra
    if (st.notifiedDay !== today && 'Notification' in window && Notification.permission === 'granted') {
      setBackupState({ notifiedDay: today });
      const reg = await navigator.serviceWorker?.getRegistration().catch(() => null);
      reg?.showNotification('Copia de seguridad de PlanMark', {
        body: 'Toca para guardar la copia de hoy de tus proyectos.',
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
  if (timer) return;
  timer = setInterval(check, 60_000);
  setTimeout(check, 4000); // al abrir la app (si ya pasó la hora y no se hizo hoy)
  document.addEventListener('visibilitychange', () => !document.hidden && setTimeout(check, 1500));
  navigator.connection?.addEventListener?.('change', () => setTimeout(check, 1500));
}

// ---------- Configuración ----------
export async function renderBackupCard(box) {
  const st = backupState();
  const folder = canPickFolder() ? await savedFolder() : null;
  const route = folder ? `Carpeta «${esc(folder.name)}» · ${FIXED_NAME}` : 'Descargas (por defecto) · PlanMark-copia-AAAA-MM-DD.zip';
  box.innerHTML = `
    <div class="backup-block">
      <p class="pop-title">Copia diaria</p>
      <label class="check-label"><input type="checkbox" id="bk-enabled" ${st.enabled ? 'checked' : ''} /> Avisarme cada día a las</label>
      <input type="time" id="bk-time" value="${pad(st.hour)}:${pad(st.minute)}" class="bk-time" />
      <p class="muted small">Antes de cada copia verás su tamaño y decidirás si hacerla en ese momento.</p>
    </div>

    <div class="backup-block">
      <p class="pop-title">${ICON_PHONE} En este dispositivo</p>
      <label class="check-label"><input type="checkbox" id="bk-device" ${st.device ? 'checked' : ''} /> Incluir en la copia diaria</label>
      <div class="backup-route">
        <span class="muted small">Se guarda en</span>
        <strong>${route}</strong>
        ${folder ? '<small class="muted">Cada copia reemplaza a la anterior: siempre hay una sola.</small>' : '<small class="muted">Cada copia es un archivo nuevo con la fecha: borra las antiguas desde la app Archivos.</small>'}
      </div>
      <div class="row-gap">
        ${canPickFolder() ? `<button type="button" class="btn btn-sm" id="bk-folder">${folder ? 'Cambiar carpeta' : 'Elegir carpeta'}</button>` : ''}
        ${folder ? '<button type="button" class="btn btn-sm" id="bk-folder-reset">Usar Descargas</button>' : ''}
      </div>
      ${canPickFolder() ? '' : `<p class="muted small">Este navegador no deja a la app elegir carpeta. Para escoger dónde se guarda cada copia, activa en
        Chrome › Configuración › Descargas la opción <strong>«Preguntar dónde guardar los archivos»</strong>.</p>`}
      <p class="muted small">${st.lastDevice ? `Última copia: ${esc(fmtDateTime(st.lastDevice))} · ${fmtBytes(st.lastDeviceBytes || 0)}` : 'Aún no se ha guardado ninguna copia en el dispositivo.'}</p>
      <div class="row-gap">
        <button type="button" class="btn btn-primary btn-sm" id="bk-device-now">Guardar copia ahora</button>
        <button type="button" class="btn btn-sm" id="bk-device-restore">Restaurar desde archivo</button>
      </div>
    </div>

    <div class="backup-block">
      <p class="pop-title">${ICON_CLOUD} Google Drive</p>
      <div id="bk-drive"></div>
    </div>`;

  box.querySelector('#bk-enabled').addEventListener('change', (e) => setBackupState({ enabled: e.target.checked }));
  box.querySelector('#bk-device').addEventListener('change', (e) => setBackupState({ device: e.target.checked }));
  box.querySelector('#bk-time').addEventListener('change', (e) => {
    const [h, m] = e.target.value.split(':').map(Number);
    if (Number.isFinite(h)) setBackupState({ hour: h, minute: m || 0, skipDay: '', snoozeUntil: 0 });
    toast(`Te avisaré cada día a las ${e.target.value}`, 'ok');
  });
  box.querySelector('#bk-folder')?.addEventListener('click', async () => {
    try {
      const dir = await chooseFolder();
      toast(`Las copias se guardarán en «${dir.name}»`, 'ok');
      renderBackupCard(box);
    } catch (err) {
      if (err?.name !== 'AbortError') toast('No se pudo usar esa carpeta', 'error');
    }
  });
  box.querySelector('#bk-folder-reset')?.addEventListener('click', async () => {
    await forgetFolder();
    toast('Las copias se guardarán en Descargas', 'info');
    renderBackupCard(box);
  });
  box.querySelector('#bk-device-now').addEventListener('click', async () => {
    await promptBackup({ manual: true, only: { device: true, drive: false } });
    renderBackupCard(box);
  });
  box.querySelector('#bk-device-restore').addEventListener('click', async () => {
    const [file] = await pickFiles({ accept: '.zip,application/zip' });
    if (!file) return;
    if (!(await confirmDialog(`¿Restaurar «${file.name}»? Se añadirán los proyectos de la copia y se actualizará lo que ya exista con la versión de la copia.`, { okLabel: 'Restaurar', danger: false }))) return;
    const pt = progressToast('Restaurando la copia', file.name);
    try {
      const r = await restoreFromZip(file, (m, f) => pt.update(m, f));
      pt.done(`${r.projects} proyecto(s) y ${r.files} archivo(s) · copia del ${new Date(r.date).toLocaleString('es')}`, 'Copia restaurada');
      setTimeout(() => location.reload(), 1500);
    } catch (err) {
      logError('Restaurar copia')(err);
      pt.fail(err.message, 'No se pudo restaurar');
    }
  });
  renderDrive(box.querySelector('#bk-drive'), () => renderBackupCard(box));
}

function renderDrive(box, refresh) {
  if (!driveConfigured()) {
    // Sin ID de cliente de Google todavía (nº 40): se anuncia como «próximamente», sin detalles técnicos
    box.innerHTML = `<p class="muted small"><strong>Próximamente:</strong> copia diaria en tu Google Drive, para no perder nada aunque
      pierdas el teléfono. Mientras tanto, usa la copia en este dispositivo y guarda el .zip en otro sitio (tu PC, la nube…).</p>`;
    return;
  }
  const st = backupState();
  box.innerHTML = st.connected ? `
      <p class="small">✅ Conectado · carpeta <strong>PlanMark - Copia de seguridad</strong></p>
      <p class="muted small">${st.lastBackup ? `Última copia: ${esc(fmtDateTime(st.lastBackup))} (${fmtBytes(st.lastBytes || 0)} subidos)` : 'Aún no se ha hecho ninguna copia.'}
        Solo se suben los archivos nuevos y se quitan los que borres.</p>
      <div class="row-gap">
        <button type="button" class="btn btn-primary btn-sm" id="bk-now">Subir copia ahora</button>
        <button type="button" class="btn btn-sm" id="bk-restore">Restaurar desde Drive</button>
        <button type="button" class="btn btn-sm" id="bk-off">Desconectar</button>
      </div>` : `
      <p class="muted small">Copia incremental en una carpeta de tu Google Drive: te protege aunque pierdas el teléfono. La app solo puede ver los archivos que ella crea.</p>
      <button type="button" class="btn btn-primary btn-sm" id="bk-connect">Conectar Google Drive</button>`;

  box.querySelector('#bk-connect')?.addEventListener('click', async () => {
    try {
      await connectDrive();
      toast('Google Drive conectado', 'ok');
      startBackupScheduler();
      await promptBackup({ manual: true, only: { device: false, drive: true } });
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  box.querySelector('#bk-now')?.addEventListener('click', async () => {
    await promptBackup({ manual: true, only: { device: false, drive: true } });
    refresh();
  });
  box.querySelector('#bk-restore')?.addEventListener('click', async () => {
    if (!(await confirmDialog('¿Restaurar la copia de Google Drive en este teléfono? Se añadirán los proyectos de la copia y se actualizará lo que ya exista con la versión de Drive.', { okLabel: 'Restaurar', danger: false }))) return;
    const pt = progressToast('Restaurando desde Google Drive', 'Preparando...');
    try {
      const r = await restoreBackup((msg, frac) => pt.update(msg, frac));
      pt.done(`${r.projects} proyecto(s) y ${r.files} archivo(s) · copia del ${new Date(r.date).toLocaleString('es')}`, 'Copia restaurada');
      setTimeout(() => location.reload(), 1500);
    } catch (err) {
      logError('Restaurar copia')(err);
      pt.fail(err.message, 'No se pudo restaurar');
    }
  });
  box.querySelector('#bk-off')?.addEventListener('click', async () => {
    if (!(await confirmDialog('¿Desconectar Google Drive? La copia que ya está en Drive no se borra.', { okLabel: 'Desconectar', danger: false }))) return;
    disconnectDrive();
    refresh();
  });
}
