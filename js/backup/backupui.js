// Copias de seguridad: en el dispositivo (.zip en Descargas o en una carpeta elegida), en la nube (servidor de PlanMark, nº 209)
// y en Google Drive (incremental).
// Tarjeta de configuración, aviso diario (tamaño + WiFi/datos) y programación.
import { logError } from '../core/errors.js';
import { db } from '../core/db.js';
import { esc, modal, toast, progressToast, confirmDialog, fmtDateTime, pickFiles, fmtSize } from '../core/ui.js';
import {
  driveConfigured, driveReady, backupState, setBackupState, connectDrive, disconnectDrive, estimateBackup, connectionType,
  runBackup, restoreBackup, backupDue, dayKey,
} from './drivebackup.js';
import { canPickFolder, savedFolder, chooseFolder, forgetFolder, estimateDeviceBackup, saveToDevice, restoreFromZip, FIXED_NAME } from './devicebackup.js';
import {
  cloudReady, cloudDaily, cloudState, setCloudState, cloudLabel, connectCloud, disconnectCloud, estimateCloud, runCloudBackup,
  listCloudBackups, deleteCloudBackup, restoreCloudBackup,
} from './cloudbackup.js';
import { session } from '../core/sync.js';

const pad = (n) => String(n).padStart(2, '0');
const NET = { wifi: '📶 Estás conectado por WiFi', cellular: '📱 Estás usando datos móviles', '': '🌐 No se pudo saber si usas WiFi o datos móviles' };
const ICON_PHONE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>';
const ICON_SERVER = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>';
const ICON_CLOUD = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 8.5a4 4 0 0 1-.5 9.5z"/></svg>';

/** Destinos activos de la copia diaria. */
const targets = () => ({ device: !!backupState().device, drive: driveReady(), cloud: cloudDaily() });

let running = false;
/** Copia en el teléfono. */
export async function doDeviceBackup() {
  const pt = progressToast('Copia en el dispositivo', 'Preparando...');
  try {
    const r = await saveToDevice({ ask: true, onProgress: (m, f) => pt.update(m, f) });
    setBackupState({ lastDevice: Date.now(), lastDeviceBytes: r.bytes, lastDeviceWhere: r.where, lastDay: dayKey() });
    pt.done(`${fmtSize(r.bytes)} · ${r.where === 'Descargas' ? `Descargas › ${r.name}` : `carpeta «${r.where}» › ${r.name}`}`, 'Copia guardada en el dispositivo');
    return true;
  } catch (err) {
    if (err?.name === 'AbortError') pt.close();
    else {
      logError('Copia en el dispositivo')(err);
      pt.fail(err.message || 'No se pudo guardar la copia', 'La copia no se completó');
    }
    return false;
  }
}
/** Copia en Google Drive (incremental). */
async function doBackup() {
  if (!navigator.onLine) return toast('Sin conexión: la copia de Drive se hará cuando vuelva la señal', 'warn'), false;
  const pt = progressToast('Copia de seguridad en Google Drive', 'Preparando...');
  try {
    const r = await runBackup((msg, frac) => pt.update(msg, frac));
    pt.done(`${fmtSize(r.bytes)} subidos · ${r.uploaded} archivo(s) nuevo(s)${r.deleted ? ` · ${r.deleted} eliminado(s)` : ''}`, 'Copia guardada en Drive');
    return true;
  } catch (err) {
    logError('Copia en Google Drive')(err);
    pt.fail(err.message || 'No se pudo completar la copia', 'La copia no se completó');
    return false;
  }
}
/** Copia en la nube (servidor de PlanMark, incremental). */
async function doCloudBackup() {
  if (!navigator.onLine) return toast('Sin conexión: la copia en la nube se hará cuando vuelva la señal', 'warn'), false;
  const pt = progressToast('Copia en la nube', 'Preparando...');
  try {
    const r = await runCloudBackup((msg, frac) => pt.update(msg, frac));
    pt.done(`${fmtSize(r.bytes)} subidos · ${r.uploaded} archivo(s) nuevo(s)`, 'Copia guardada en la nube');
    return true;
  } catch (err) {
    logError('Copia en la nube')(err);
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
    if (t.cloud) {
      const up = await doCloudBackup();
      if (up && !t.drive) setBackupState({ waitWifi: '' });
      ok = up && ok;
    }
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
async function promptBackup({ manual = false, only = null } = {}) {
  const t = only || targets();
  if (!t.device && !t.drive && !t.cloud) return toast('Activa algún destino para la copia', 'warn'), false;
  const [dev, drv, folder, cld] = await Promise.all([
    t.device ? estimateDeviceBackup() : null,
    t.drive ? estimateBackup() : null,
    t.device && canPickFolder() ? savedFolder() : null,
    // Sin conexión o con el servidor caído no se sabe cuánto falta: se avisa en la tarjeta y la copia se intenta igualmente
    t.cloud ? estimateCloud().catch((err) => ({ error: err.message })) : null,
  ]);
  const net = connectionType();
  const upload = t.drive || t.cloud;
  const big = (dev?.bytes || 0) + (drv?.newBytes || 0) + (cld?.newBytes || 0);
  const parts = [t.device, t.drive, t.cloud].filter(Boolean).length;
  return new Promise((resolve) => {
    let decided = false;
    const { el, close } = modal({
      title: 'Copia de seguridad',
      sheet: true,
      body: `
        <div class="backup-prompt">
          <p class="backup-size"><strong>${fmtSize(big)}</strong><span>${parts > 1 ? 'en total' : t.device ? 'tamaño de la copia' : t.cloud ? 'por subir a la nube' : 'por subir a Google Drive'}</span></p>
          ${t.device ? `<div class="backup-dest">${ICON_PHONE}<span><strong>En el dispositivo · ${fmtSize(dev.bytes)}</strong>
            <small>${folder ? `Carpeta «${esc(folder.name)}» (reemplaza la copia anterior)` : 'Carpeta Descargas'} · no gasta datos</small></span></div>` : ''}
          ${t.cloud ? `<div class="backup-dest">${ICON_SERVER}<span><strong>En la nube · ${cld.error ? 'no se pudo consultar' : `${fmtSize(cld.newBytes)} por subir`}</strong>
            <small>${cld.error ? esc(cld.error) : `${cld.newFiles ? `${cld.newFiles} archivo(s) nuevo(s) y los datos del día` : 'Solo los datos del día'} · copia completa ${fmtSize(cld.totalBytes)}`}</small></span></div>` : ''}
          ${t.drive ? `<div class="backup-dest">${ICON_CLOUD}<span><strong>Google Drive · ${fmtSize(drv.newBytes)} por subir</strong>
            <small>${drv.newFiles ? `${drv.newFiles} archivo(s) nuevo(s) y los datos del día` : 'Solo los datos del día'} · copia completa ${fmtSize(drv.totalBytes)}</small></span></div>` : ''}
          ${upload ? `<p class="backup-net ${net}">${NET[net]}</p>
            ${net === 'cellular' && (drv?.newBytes || 0) + (cld?.newBytes || 0) > 20 * 1048576 ? '<p class="small text-danger">Es bastante para datos móviles: quizá prefieras esperar a tener WiFi.</p>' : ''}` : ''}
          <div class="backup-actions">
            <button type="button" class="btn btn-primary btn-block" data-act="now">Hacer copia ahora</button>
            ${upload && net !== 'wifi' ? `<button type="button" class="btn btn-block" data-act="wifi">${t.device ? 'Guardar en el dispositivo y subir con WiFi' : 'Esperar a tener WiFi'}</button>` : ''}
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
          if (t.device) await runTargets({ device: true, drive: false, cloud: false });
          setBackupState({ waitWifi: dayKey() });
          toast(navigator.connection ? 'Subiré la copia en cuanto tengas WiFi' : 'Te lo vuelvo a preguntar dentro de una hora', 'info');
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
  // «Esperar a tener WiFi»: lo que se sube (Drive, nube) se pregunta al tener WiFi (lo del dispositivo ya se hizo)
  if (st.waitWifi === today && (driveReady() || cloudDaily())) {
    if (navigator.connection && connectionType() !== 'wifi') return;
    if (!document.hidden && !document.querySelector('#modal-root > *')) {
      prompting = true;
      try {
        await promptBackup({ only: { device: false, drive: driveReady(), cloud: cloudDaily() } });
      } finally {
        prompting = false;
      }
    }
    return;
  }
  if (!backupDue(new Date(), cloudDaily())) return;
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
      <p class="muted small">${st.lastDevice ? `Última copia: ${esc(fmtDateTime(st.lastDevice))} · ${fmtSize(st.lastDeviceBytes || 0)}` : 'Aún no se ha guardado ninguna copia en el dispositivo.'}</p>
      <div class="row-gap">
        <button type="button" class="btn btn-primary btn-sm" id="bk-device-now">Guardar copia ahora</button>
        <button type="button" class="btn btn-sm" id="bk-device-restore">Restaurar desde archivo</button>
      </div>
    </div>

    <div class="backup-block" id="bk-cloud-block">
      <p class="pop-title">${ICON_SERVER} En la nube (servidor PlanMark)</p>
      <div id="bk-cloud"></div>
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
    await promptBackup({ manual: true, only: { device: true, drive: false, cloud: false } });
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
  renderCloud(box.querySelector('#bk-cloud'), () => renderBackupCard(box));
}

// ---------- Copia en la nube (nº 209) ----------
function renderCloud(box, refresh) {
  const st = cloudState();
  const team = session.mode === 'server';
  if (!cloudReady()) {
    box.innerHTML = `
      <p class="muted small">Guarda copias completas en el servidor de PlanMark: si pierdes o cambias de teléfono, las recuperas con tu
        cuenta. Solo se suben los archivos nuevos y el servidor conserva tus últimas 10 copias.</p>
      ${st.email && st.url ? `<p class="small text-danger">La sesión con el servidor caducó: vuelve a conectar.</p>` : ''}
      <button type="button" class="btn btn-primary btn-sm" id="bk-cloud-connect">Conectar con el servidor</button>`;
    box.querySelector('#bk-cloud-connect').addEventListener('click', () => connectDialog(refresh));
    return;
  }
  box.innerHTML = `
    <p class="small">✅ Conectado · <strong>${esc(cloudLabel())}</strong></p>
    <label class="check-label"><input type="checkbox" id="bk-cloud-daily" ${st.daily !== false ? 'checked' : ''} /> Incluir en la copia diaria</label>
    <p class="muted small">${st.lastBackup ? `Última copia: ${esc(fmtDateTime(st.lastBackup))} (${fmtSize(st.lastBytes || 0)} subidos)` : 'Aún no se ha hecho ninguna copia en la nube desde este dispositivo.'}</p>
    <div class="row-gap">
      <button type="button" class="btn btn-primary btn-sm" id="bk-cloud-now">Subir copia ahora</button>
      <button type="button" class="btn btn-sm" id="bk-cloud-list">Ver copias y restaurar</button>
      ${team ? '' : '<button type="button" class="btn btn-sm" id="bk-cloud-off">Desconectar</button>'}
    </div>`;
  box.querySelector('#bk-cloud-daily').addEventListener('change', (e) => setCloudState({ daily: e.target.checked }));
  box.querySelector('#bk-cloud-now').addEventListener('click', async () => {
    await promptBackup({ manual: true, only: { device: false, drive: false, cloud: true } });
    refresh();
  });
  box.querySelector('#bk-cloud-list').addEventListener('click', () => cloudListDialog(refresh));
  box.querySelector('#bk-cloud-off')?.addEventListener('click', async () => {
    if (!(await confirmDialog('¿Desconectar la copia en la nube? Las copias que ya están en el servidor no se borran.', { okLabel: 'Desconectar', danger: false }))) return;
    await disconnectCloud();
    refresh();
  });
}

function connectDialog(refresh) {
  const st = cloudState();
  let create = false;
  modal({
    title: 'Copia en la nube',
    submitLabel: 'Conectar',
    body: `
      <p class="muted small">Escribe la dirección del servidor de PlanMark y tu cuenta. Si aún no tienes cuenta en ese servidor, márcalo abajo.</p>
      <label class="field"><span>Dirección del servidor</span>
        <input name="url" type="url" inputmode="url" autocomplete="url" placeholder="https://planmark.tuempresa.com" value="${esc(st.url || '')}" required /></label>
      <label class="field cloud-name hidden"><span>Tu nombre</span><input name="name" autocomplete="name" /></label>
      <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" value="${esc(st.email || '')}" required /></label>
      <label class="field"><span>Contraseña</span><input name="password" type="password" autocomplete="current-password" required /></label>
      <label class="check-label"><input type="checkbox" name="create" id="bk-cloud-create" /> Crear una cuenta nueva en ese servidor</label>`,
    onOpen: (el) => {
      el.querySelector('#bk-cloud-create').addEventListener('change', (e) => {
        create = e.target.checked;
        el.querySelector('.cloud-name').classList.toggle('hidden', !create);
        el.querySelector('[name=password]').autocomplete = create ? 'new-password' : 'current-password';
      });
    },
    onSubmit: async (v) => {
      try {
        await connectCloud({ url: v.url, email: v.email.trim(), password: v.password, name: (v.name || '').trim(), create });
      } catch (err) {
        toast(err.message, 'error');
        return false;
      }
      startBackupScheduler();
      refresh();
      // Teléfono nuevo (sin proyectos): lo normal es recuperar una copia, no subir una vacía
      if (!(await db.all('projects')).length) {
        toast('Conectado. Para recuperar tus proyectos: «Ver copias y restaurar».', 'ok', { important: true });
        return;
      }
      toast('Copia en la nube conectada', 'ok');
      // Después de cerrar este formulario (si no, quedaba abierto debajo del aviso de la copia)
      setTimeout(() => promptBackup({ manual: true, only: { device: false, drive: false, cloud: true } }).then(refresh), 250);
    },
  });
}

async function cloudListDialog(refresh) {
  const { el, close } = modal({ title: 'Copias en la nube', sheet: true, body: '<p class="muted small">Cargando…</p>' });
  const body = el.querySelector('.modal-body');
  const paint = async () => {
    let r;
    try {
      r = await listCloudBackups();
    } catch (err) {
      body.innerHTML = `<p class="small text-danger">${esc(err.message)}</p>`;
      return;
    }
    body.innerHTML = `
      <p class="muted small">Espacio usado: <strong>${fmtSize(r.used)}</strong> de ${fmtSize(r.quota)} · se guardan las últimas ${r.kept} copias.</p>
      ${r.backups.length ? `<ul class="cloud-list">${r.backups.map((b) => `
        <li class="cloud-item">
          <span><strong>${esc(fmtDateTime(b.createdAt))}</strong>
            <small class="muted">${esc(b.device || '')} · ${b.projects} proyecto(s) · ${b.files} archivo(s) · ${fmtSize(b.filesBytes + b.dataBytes)}</small></span>
          <span class="row-gap">
            <button type="button" class="btn btn-sm btn-primary" data-restore="${esc(b.id)}">Restaurar</button>
            <button type="button" class="btn btn-sm" data-del="${esc(b.id)}" aria-label="Borrar esta copia">Borrar</button>
          </span>
        </li>`).join('')}</ul>` : '<p class="muted small">Todavía no hay copias en el servidor.</p>'}`;
    body.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', async () => {
      const item = r.backups.find((x) => x.id === b.dataset.restore);
      if (!(await confirmDialog(`¿Restaurar la copia del ${fmtDateTime(item.createdAt)}? Se añadirán sus proyectos y se actualizará lo que ya exista con la versión de la copia.`, { okLabel: 'Restaurar', danger: false }))) return;
      close();
      const pt = progressToast('Restaurando desde la nube', 'Preparando...');
      try {
        const res = await restoreCloudBackup(item.id, (m, f) => pt.update(m, f));
        pt.done(`${res.projects} proyecto(s) y ${res.files} archivo(s) descargados · copia del ${new Date(res.date).toLocaleString('es')}`, 'Copia restaurada');
        setTimeout(() => location.reload(), 1500);
      } catch (err) {
        logError('Restaurar copia (nube)')(err);
        pt.fail(err.message, 'No se pudo restaurar');
      }
    }));
    body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmDialog('¿Borrar esta copia del servidor? No se puede deshacer.', { okLabel: 'Borrar' }))) return;
      try {
        await deleteCloudBackup(b.dataset.del);
        toast('Copia borrada del servidor', 'ok', { important: true });
      } catch (err) {
        toast(err.message, 'error');
      }
      paint();
      refresh();
    }));
  };
  paint();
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
      <p class="muted small">${st.lastBackup ? `Última copia: ${esc(fmtDateTime(st.lastBackup))} (${fmtSize(st.lastBytes || 0)} subidos)` : 'Aún no se ha hecho ninguna copia.'}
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
      await promptBackup({ manual: true, only: { device: false, drive: true, cloud: false } });
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  box.querySelector('#bk-now')?.addEventListener('click', async () => {
    await promptBackup({ manual: true, only: { device: false, drive: true, cloud: false } });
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
