// Copias de seguridad (nº 210 y 247). En ⚙ › Copia de seguridad hay solo dos opciones: «En este dispositivo» y «En el servidor» (en
// proceso: ver `serverOpen`). «Guardar copia» hace siempre una completa en un solo archivo; la automática, una vez al día (a partir
// de la hora guardada, o al abrir la app si ya pasó), solo guarda lo que cambió. La del servidor, cada CLOUD_EVERY con la app abierta.
import { logError } from '../core/errors.js';
import { db } from '../core/db.js';
import { esc, modal, toast, progressToast, confirmDialog, fmtDateTime, pickFiles, fmtSize, download } from '../core/ui.js';
import { backupState, setBackupState, connectionType, dayKey } from './backupstate.js';
import { canPickFolder, savedFolder, forgetFolder, saveToDevice, restoreFromZips, restoreFromFolder, MIRROR, buildBackupZip } from './devicebackup.js';
import { backupPdfParts, shareFile } from './backuppdf.js';
import {
  cloudReady, cloudAuto, cloudState, setCloudState, cloudLabel, connectCloud, disconnectCloud, runCloudBackup,
  listCloudBackups, deleteCloudBackup, restoreCloudBackup, verifyCloudEmail, resendCloudVerify,
} from './cloudbackup.js';
import { session } from '../core/sync.js';

const CLOUD_EVERY = 2 * 3600_000; // la copia automática en la nube, como mucho cada 2 h (y solo si hay cambios)
const CELLULAR_MAX = 20 * 1048576; // con datos móviles, si hay que subir más que esto se espera al WiFi
const ICON_PHONE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>';
const ICON_SERVER = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>';
/** ¿Puede este navegador enviar un PDF con el menú «Compartir» (WhatsApp, correo…)? */
const canShareFiles = () => {
  try {
    return typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [new File(['%PDF'], 'copia.pdf', { type: 'application/pdf' })] });
  } catch {
    return false;
  }
};

const changesText = (r) => (r.changes == null ? 'copia completa' : `${r.changes} cambio(s)`);

/**
 * Aviso de progreso que solo aparece si el trabajo tarda (las copias automáticas pequeñas no deben molestar).
 * Hecho a mano (`auto: false`), aparece al momento.
 */
function jobToast(title, auto) {
  let pt = null;
  let msg = 'Preparando...';
  let frac;
  const show = () => {
    pt ||= progressToast(title, msg);
    return pt;
  };
  const timer = auto ? setTimeout(show, 1500) : (show(), null);
  return {
    update(m, f) {
      msg = m ?? msg;
      frac = f;
      pt?.update(msg, frac);
    },
    done(m, ttl) {
      clearTimeout(timer);
      if (pt) pt.done(m, ttl);
      else if (!auto) toast(m, 'ok', { title: ttl, important: true });
    },
    fail(m, ttl) {
      clearTimeout(timer);
      if (pt) pt.fail(m, ttl);
      else toast(m, auto ? 'warn' : 'error', { title: ttl });
    },
    close() {
      clearTimeout(timer);
      pt?.close();
    },
  };
}
/** En las automáticas, un mismo fallo se avisa como mucho una vez al día por destino. */
function autoFail(job, target, err, title) {
  const st = backupState();
  const day = dayKey();
  if (st.failDay?.[target] === day) return job.close();
  setBackupState({ failDay: { ...(st.failDay || {}), [target]: day } });
  job.fail(err.message || 'No se pudo completar la copia', title);
}

let running = false;
/** Copia en el dispositivo (solo lo que cambió). `auto`: hecha sola por la programación. */
export async function doDeviceBackup({ auto = false, full = false } = {}) {
  const job = jobToast('Copia en el dispositivo', auto);
  try {
    const r = await saveToDevice({ ask: !auto, full, onProgress: (m, f) => job.update(m, f) });
    if (r.needsPermission) {
      job.close();
      toast(`Para seguir guardando la copia en la carpeta «${r.where}» hace falta tu permiso`, 'warn', {
        key: 'bk-perm',
        action: { label: 'Permitir', run: () => doDeviceBackup() },
      });
      return false;
    }
    setBackupState({ lastDay: dayKey(), lastDeviceCheck: Date.now(), ...(r.skipped ? {} : { lastDevice: Date.now(), lastDeviceBytes: r.bytes, lastDeviceWhere: r.where, lastDeviceChanges: r.changes ?? null }) });
    if (r.skipped) job.done('No hay cambios desde la última copia', 'Copia al día');
    else job.done(`${changesText(r)} · ${fmtSize(r.bytes)} · ${r.where === 'Descargas' ? `Descargas › ${r.name}` : `carpeta «${r.where}» › ${r.name}`}`, 'Copia guardada en el dispositivo');
    return true;
  } catch (err) {
    if (err?.name === 'AbortError') job.close();
    else {
      logError('Copia en el dispositivo')(err);
      if (auto) autoFail(job, 'device', err, 'La copia en el dispositivo no se completó');
      else job.fail(err.message || 'No se pudo guardar la copia', 'La copia no se completó');
    }
    return false;
  }
}
let cloudRetryAt = 0;
/** Copia en la nube (servidor de PlanMark): solo los archivos nuevos y los datos que cambiaron. */
async function doCloudBackup({ auto = false } = {}) {
  if (!navigator.onLine) return auto || toast('Sin conexión: la copia en la nube se hará cuando vuelva la señal', 'warn'), false;
  const job = jobToast('Copia en la nube', auto);
  try {
    const cellular = connectionType() === 'cellular';
    const r = await runCloudBackup((msg, frac) => job.update(msg, frac), { maxUpload: auto && cellular ? CELLULAR_MAX : Infinity });
    if (r.waiting) {
      job.close();
      setCloudState({ waitingBytes: r.newBytes });
      cloudRetryAt = Date.now() + 10 * 60_000; // y antes si cambia la conexión
      return false;
    }
    setCloudState({ waitingBytes: 0 });
    if (r.skipped) job.done('No hay cambios desde la última copia', 'Copia al día');
    else job.done(`${changesText(r)} · ${fmtSize(r.bytes)} subidos${r.uploaded ? ` · ${r.uploaded} archivo(s) nuevo(s)` : ''}`, 'Copia guardada en la nube');
    return true;
  } catch (err) {
    logError('Copia en la nube')(err);
    cloudRetryAt = Date.now() + 15 * 60_000;
    if (auto) autoFail(job, 'cloud', err, 'La copia en la nube no se completó');
    else job.fail(err.message || 'No se pudo completar la copia', 'La copia no se completó');
    return false;
  }
}
/** Hace las copias de una en una (nunca dos a la vez). */
async function exclusive(fn) {
  if (running) return toast('La copia de seguridad ya está en marcha', 'info', { important: true }), false;
  running = true;
  try {
    return await fn();
  } finally {
    running = false;
  }
}

// ---------- Programación ----------
/** ¿Toca la copia diaria del dispositivo? Pasada la hora de hoy y sin hacer hoy. */
function dailyDue(now = new Date()) {
  const st = backupState();
  if (!st.enabled || !st.device) return false;
  if (st.lastDay === dayKey(now)) return false;
  if (st.snoozeUntil && Date.now() < st.snoozeUntil) return false;
  return now.getHours() * 60 + now.getMinutes() >= st.hour * 60 + st.minute;
}
const cloudDue = () => cloudAuto() && navigator.onLine && Date.now() >= cloudRetryAt && Date.now() - (cloudState().lastCheck || 0) >= CLOUD_EVERY;

let timer = null;
async function check() {
  if (running) return;
  if (dailyDue()) {
    if (document.hidden) {
      // App en segundo plano: un aviso del sistema (una vez al día) para que la abra; la copia se hace al abrirla
      const st = backupState();
      if (st.notifiedDay !== dayKey() && 'Notification' in window && Notification.permission === 'granted') {
        setBackupState({ notifiedDay: dayKey() });
        const reg = await navigator.serviceWorker?.getRegistration().catch(() => null);
        reg?.showNotification('Copia de seguridad de PlanMark', {
          body: 'Abre la app para guardar los cambios de hoy en la copia.',
          tag: 'obraplan-backup',
          data: { url: location.href.split('#')[0] + '#/' },
        });
      }
    } else {
      await exclusive(() => doDeviceBackup({ auto: true }));
    }
  }
  if (cloudDue() && !running) await exclusive(() => doCloudBackup({ auto: true }));
}
export function startBackupScheduler() {
  if (timer) return;
  timer = setInterval(check, 60_000);
  setTimeout(check, 4000); // al abrir la app
  document.addEventListener('visibilitychange', () => !document.hidden && setTimeout(check, 1500));
  navigator.connection?.addEventListener?.('change', () => {
    cloudRetryAt = 0;
    setTimeout(check, 1500);
  });
  addEventListener('online', () => {
    cloudRetryAt = 0;
    setTimeout(check, 1500);
  });
}

// ---------- Configuración ----------
const restoreDone = (r, pt) => {
  pt.done(`${r.projects} proyecto(s) y ${r.files} archivo(s)${r.changes ? ` · ${r.changes} copia(s) de cambios` : ''} · copia del ${new Date(r.date).toLocaleString('es')}`, 'Copia restaurada');
  if (r.gap) toast('Falta alguna copia de cambios intermedia: se restauró hasta la última que estaba completa', 'warn');
  setTimeout(() => location.reload(), r.gap ? 4000 : 1500);
};

// ---------- Copia en un solo archivo (nº 223) ----------
const fileStamp = () => {
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
};
/** Toda la app (proyectos, planos, fotos, ajustes) por el menú «Compartir» del sistema, dentro de un PDF (Chrome no comparte .zip). */
async function shareBackup() {
  const pt = progressToast('Compartir copia', 'Preparando...');
  try {
    const zip = await buildBackupZip((m, f) => pt.update(m, f));
    const base = `PlanMark-copia-${fileStamp()}`;
    const when = new Date().toLocaleString('es', { dateStyle: 'long', timeStyle: 'short' });
    const blobs = backupPdfParts(zip, {
      title: 'Copia de seguridad de PlanMark',
      zipName: `${base}.zip`,
      lines: [
        `Hecha el ${when}. Lleva todos los proyectos (planos, tareas, fotos, partes, modelos y equipos) y los ajustes de la app.`,
        'Para restaurarla: abre PlanMark > Configuración (rueda dentada) > Copia de seguridad > «Restaurar copia» y elige este mismo archivo PDF.',
        'Los proyectos de la copia se añaden a los que ya tengas; los que ya existan se actualizan con la versión de la copia.',
        'No cambies este archivo: la copia va adjunta dentro del PDF.',
      ],
    });
    if (!blobs) {
      // Más de 99 partes (varios GB): mejor un solo .zip en Descargas
      download(`${base}.zip`, zip);
      pt.done(`${fmtSize(zip.size)} · Descargas › ${base}.zip`, 'Copia guardada');
      toast('La copia es demasiado grande para compartirla: está en Descargas. En WhatsApp, adjúntala con 📎 › Documento', 'warn', { important: true });
      return;
    }
    const files = blobs.map((b, i) => new File([b], blobs.length > 1 ? `${base}-parte${i + 1}de${blobs.length}.pdf` : `${base}.pdf`, { type: 'application/pdf' }));
    const meta = { title: 'Copia de PlanMark', text: `Copia de seguridad de PlanMark (${when}). Para restaurarla: PlanMark › Configuración › Copia de seguridad › Restaurar copia.` };
    if (files.length > 1) {
      // Chrome no comparte más de 50 MB de una vez (nº 224): una parte por toque
      pt.close();
      sendParts(files, meta, zip, base);
      return;
    }
    const [file] = files;
    const send = async () => {
      const r = await shareFile(file, meta);
      if (r === null) {
        download(file.name, file);
        toast(`Tu navegador no deja compartir archivos: la copia está en Descargas › ${file.name}`, 'warn');
      }
      return r;
    };
    try {
      const r = await send();
      if (r === false) pt.close();
      else pt.done(`${fmtSize(file.size)} · ${file.name}`, r ? 'Copia enviada' : 'Copia guardada');
    } catch (err) {
      if (err?.name !== 'NotAllowedError') throw err;
      // Preparar la copia tardó y el navegador pide otro toque para abrir el menú «Compartir»
      pt.close();
      toast(`La copia está lista (${fmtSize(file.size)})`, 'ok', { title: 'Compartir copia', important: true, duration: 30000,
        action: { label: 'Enviar', run: () => send().catch((e) => toast(e.message || 'No se pudo compartir', 'error')) } });
    }
  } catch (err) {
    logError('Compartir copia')(err);
    pt.fail(err.message || 'No se pudo preparar la copia', 'La copia no se completó');
  }
}

/** Ventana para enviar una copia partida (nº 224): un botón por parte (cada envío necesita su toque) y, aparte, el .zip entero. */
function sendParts(files, meta, zip, base) {
  const n = files.length;
  const btns = files.map((f, i) => `
    <button type="button" class="bk-part" data-part="${i}">
      <span class="bk-part-n">${i + 1}</span>
      <span class="bk-part-txt"><strong>Enviar parte ${i + 1} de ${n}</strong><small>${esc(fmtSize(f.size))}</small></span>
    </button>`).join('');
  modal({
    title: 'Enviar la copia en partes',
    body: `
      <p>La copia pesa <strong>${esc(fmtSize(zip.size))}</strong> y Chrome solo deja compartir hasta 50 MB de una vez, así que va en
        <strong>${n} partes</strong>. Envía cada una (pueden ir al mismo chat).</p>
      <div class="bk-parts">${btns}</div>
      <p class="muted small">Para restaurarla: guarda las ${n} partes y elígelas juntas en «Restaurar copia».</p>
      <p class="muted small">¿Prefieres un solo archivo? Descárgalo y en WhatsApp adjúntalo con 📎 › Documento.</p>
      <button type="button" class="btn" id="bk-parts-zip">Descargar copia (.zip)</button>`,
    onOpen: (wrap) => {
      wrap.querySelectorAll('[data-part]').forEach((btn) => btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const f = files[Number(btn.dataset.part)];
        btn.disabled = true;
        try {
          const r = await shareFile(f, { ...meta, title: `${meta.title} (${btn.dataset.part * 1 + 1}/${n})` });
          if (r === null) {
            download(f.name, f);
            toast(`Tu navegador no deja compartir archivos: la parte está en Descargas › ${f.name}`, 'warn');
          }
          if (r !== false) {
            btn.classList.add('sent');
            btn.querySelector('strong').textContent = r ? `Parte ${btn.dataset.part * 1 + 1} enviada` : `Parte ${btn.dataset.part * 1 + 1} guardada`;
          }
          if (wrap.querySelectorAll('.bk-part.sent').length === n) toast(`Las ${n} partes de la copia, enviadas`, 'ok', { important: true, title: 'Copia enviada' });
        } catch (err) {
          toast(err.message || 'No se pudo compartir', 'error');
        } finally {
          btn.disabled = false;
        }
      }));
      wrap.querySelector('#bk-parts-zip').addEventListener('click', () => download(`${base}.zip`, zip));
    },
  });
}

/** La copia en el servidor se abre al publicarlo (nº 247). Mientras tanto se anuncia; las pruebas la activan con esta clave. */
const serverOpen = () => {
  try {
    return localStorage.getItem('obraplan.serverBackup') === '1';
  } catch {
    return false;
  }
};

export async function renderBackupCard(box) {
  const st = backupState();
  const folder = canPickFolder() ? await savedFolder() : null; // elegida antes del nº 247: se sigue usando
  const share = canShareFiles();
  const working = cloudReady() || serverOpen() || !!cloudState().url;
  box.innerHTML = `
    <div class="bk-option">
      <h4>${ICON_PHONE} En este dispositivo</h4>
      <p class="muted small">Todos tus proyectos, planos y fotos en un archivo, en ${folder ? `la carpeta «${esc(folder.name)}» › ${MIRROR}` : 'Descargas'}.</p>
      <button type="button" class="btn btn-primary btn-block" id="bk-device-now">Guardar copia</button>
      <div class="bk-pair">
        ${share ? '<button type="button" class="btn" id="bk-share">Compartir copia</button>' : ''}
        <button type="button" class="btn" id="bk-device-restore">Restaurar copia</button>
      </div>
      <p class="small bk-last">${st.lastDevice ? `Última copia: ${esc(fmtDateTime(st.lastDevice))}` : 'Aún no has guardado ninguna copia.'}</p>
      <label class="check-label"><input type="checkbox" id="bk-enabled" ${st.enabled && st.device ? 'checked' : ''} /> Guardar los cambios sola cada día</label>
      ${folder || (canPickFolder() && matchMedia('(pointer: fine)').matches) ? `<p class="small bk-folder">
        <button type="button" class="link" id="bk-folder-restore">Restaurar desde una carpeta</button>
        ${folder ? '<button type="button" class="link" id="bk-folder-reset">Guardar en Descargas</button>' : ''}</p>` : ''}
    </div>

    <div class="bk-option">
      <h4>${ICON_SERVER} En el servidor ${working ? '' : '<span class="beta-tag">En proceso</span>'}</h4>
      ${working ? '<div id="bk-cloud"></div>' : `<p class="muted small">Tus proyectos guardados en el servidor de PlanMark, para recuperarlos con tu cuenta en
        cualquier dispositivo. La estamos implementando: todavía no se puede usar.</p>`}
    </div>`;

  const refresh = () => renderBackupCard(box);
  box.querySelector('#bk-enabled').addEventListener('change', (e) => setBackupState({ enabled: e.target.checked, device: e.target.checked }));
  box.querySelector('#bk-folder-reset')?.addEventListener('click', async () => {
    await forgetFolder();
    toast('Las copias se guardarán en Descargas', 'info', { important: true });
    refresh();
  });
  box.querySelector('#bk-device-now').addEventListener('click', async () => {
    // Siempre completa: un solo archivo basta para restaurar (en la carpeta, el espejo ya lo está)
    await exclusive(() => doDeviceBackup({ full: true }));
    refresh();
  });
  box.querySelector('#bk-share')?.addEventListener('click', () => exclusive(shareBackup));
  box.querySelector('#bk-device-restore').addEventListener('click', async () => {
    const files = await pickFiles({ multiple: true });
    if (!files.length) return;
    const what = files.length === 1 ? `«${files[0].name}»` : `estas ${files.length} copias`;
    if (!(await confirmDialog(`¿Restaurar ${what}? Se añadirán los proyectos de la copia y se actualizará lo que ya exista con la versión de la copia.`, { okLabel: 'Restaurar', danger: false }))) return;
    const pt = progressToast('Restaurando la copia', files.length === 1 ? files[0].name : `${files.length} archivos`);
    try {
      restoreDone(await restoreFromZips(files, (m, f) => pt.update(m, f)), pt);
    } catch (err) {
      if (!err.expected) logError('Restaurar copia')(err);
      pt.fail(err.message, 'No se pudo restaurar');
    }
  });
  box.querySelector('#bk-folder-restore')?.addEventListener('click', async () => {
    let dir;
    try {
      dir = await window.showDirectoryPicker({ id: 'obraplan-copias', mode: 'read' });
    } catch {
      return;
    }
    if (!(await confirmDialog(`¿Restaurar la copia de la carpeta «${dir.name}»? Se añadirán sus proyectos y se actualizará lo que ya exista.`, { okLabel: 'Restaurar', danger: false }))) return;
    const pt = progressToast('Restaurando la copia', dir.name);
    try {
      restoreDone(await restoreFromFolder(dir, (m, f) => pt.update(m, f)), pt);
    } catch (err) {
      if (!err.expected) logError('Restaurar copia (carpeta)')(err);
      pt.fail(err.message, 'No se pudo restaurar');
    }
  });
  if (working) renderCloud(box.querySelector('#bk-cloud'), refresh);
}

// ---------- Copia en la nube (nº 209) ----------
function renderCloud(box, refresh) {
  const st = cloudState();
  const team = session.mode === 'server';
  if (!cloudReady()) {
    box.innerHTML = `
      <p class="muted small">Guarda tus proyectos en el servidor de PlanMark: si pierdes o cambias de teléfono, los recuperas con tu
        cuenta. Se hace sola y solo sube lo que cambió; el servidor guarda tus últimas versiones.</p>
      ${st.email && st.url ? `<p class="small text-danger">La sesión con el servidor caducó: vuelve a conectar.</p>` : ''}
      <button type="button" class="btn btn-primary btn-sm" id="bk-cloud-connect">Conectar con el servidor</button>`;
    box.querySelector('#bk-cloud-connect').addEventListener('click', () => connectDialog(refresh));
    return;
  }
  box.innerHTML = `
    <p class="small">Conectado · <strong>${esc(cloudLabel())}</strong></p>
    <label class="check-label"><input type="checkbox" id="bk-cloud-daily" ${st.daily !== false ? 'checked' : ''} /> Subir los cambios sola cada 2 horas</label>
    <p class="muted small">${st.lastBackup ? `Última copia: ${esc(fmtDateTime(st.lastBackup))} · ${st.lastChanges == null ? 'completa' : `${st.lastChanges} cambio(s)`} · ${fmtSize(st.lastBytes || 0)} subidos` : 'Aún no se ha hecho ninguna copia en la nube desde este dispositivo.'}</p>
    ${st.waitingBytes ? `<p class="small">📶 Hay ${fmtSize(st.waitingBytes)} de archivos nuevos por subir: se subirán al tener WiFi (o pulsa «Subir ahora»).</p>` : ''}
    <div class="row-gap">
      <button type="button" class="btn btn-primary btn-sm" id="bk-cloud-now">Subir ahora</button>
      <button type="button" class="btn btn-sm" id="bk-cloud-list">Ver copias y restaurar</button>
      ${team ? '' : '<button type="button" class="btn btn-sm" id="bk-cloud-off">Desconectar</button>'}
    </div>`;
  box.querySelector('#bk-cloud-daily').addEventListener('change', (e) => setCloudState({ daily: e.target.checked }));
  box.querySelector('#bk-cloud-now').addEventListener('click', async () => {
    await exclusive(() => doCloudBackup());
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
  let dialogEl = null;
  const finishConnected = async () => {
    startBackupScheduler();
    refresh();
    // Teléfono nuevo (sin proyectos): lo normal es recuperar una copia, no subir una vacía
    if (!(await db.all('projects')).length) {
      toast('Conectado. Para recuperar tus proyectos: «Ver copias y restaurar».', 'ok', { important: true });
      return;
    }
    toast('Copia en la nube conectada: subiendo la primera copia', 'ok', { important: true });
    // La primera copia (completa) empieza sola; las siguientes solo llevan los cambios
    setTimeout(() => exclusive(() => doCloudBackup()).then(refresh), 250);
  };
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
      <label class="field cloud-code hidden"><span>Código de verificación (2 pasos)</span>
        <input name="code" class="auth-code" autocomplete="one-time-code" placeholder="123456 o código de recuperación" /></label>
      <label class="check-label"><input type="checkbox" name="create" id="bk-cloud-create" /> Crear una cuenta nueva en ese servidor</label>`,
    onOpen: (el) => {
      dialogEl = el;
      el.querySelector('#bk-cloud-create').addEventListener('change', (e) => {
        create = e.target.checked;
        el.querySelector('.cloud-name').classList.toggle('hidden', !create);
        if (create) el.querySelector('.cloud-code').classList.add('hidden');
        el.querySelector('[name=password]').autocomplete = create ? 'new-password' : 'current-password';
      });
    },
    onSubmit: async (v) => {
      let user;
      try {
        user = await connectCloud({ url: v.url, email: v.email.trim(), password: v.password, name: (v.name || '').trim(), create, code: (v.code || '').trim() });
      } catch (err) {
        if (err.need === 'code' && dialogEl) {
          const wrap = dialogEl.querySelector('.cloud-code');
          wrap.classList.remove('hidden');
          wrap.querySelector('input').focus();
          toast(err.message, 'info', { important: true });
        } else {
          toast(err.message, 'error');
        }
        return false;
      }
      if (user?.verified === false) {
        refresh();
        setTimeout(() => verifyCloudDialog(user.email || v.email.trim(), finishConnected)); // con esta ventana ya cerrada
        return;
      }
      await finishConnected();
    },
  });
}

function verifyCloudDialog(email, onVerified) {
  modal({
    title: 'Confirmar correo',
    submitLabel: 'Confirmar',
    body: `
      <p class="muted small">Hemos enviado un código de 6 cifras a <strong>${esc(email)}</strong>. Escríbelo para activar la copia en la nube.</p>
      <label class="field"><span>Código de 6 cifras</span>
        <input name="code" class="auth-code" inputmode="numeric" autocomplete="one-time-code" required /></label>
      <button type="button" class="link small" id="bk-cloud-resend">Reenviar código</button>`,
    onOpen: (el) => {
      el.querySelector('#bk-cloud-resend').addEventListener('click', async () => {
        try {
          await resendCloudVerify();
          toast('Código reenviado a tu correo', 'ok', { important: true });
        } catch (err) {
          toast(err.message || 'No se pudo reenviar el código', 'error');
        }
      });
    },
    onSubmit: async (v) => {
      try {
        await verifyCloudEmail((v.code || '').trim());
      } catch (err) {
        toast(err.message || 'Código no válido', 'error');
        return false;
      }
      await onVerified();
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
      <p class="muted small">Espacio usado: <strong>${fmtSize(r.used)}</strong> de ${fmtSize(r.quota)} · se guardan las últimas ${r.kept} copias y una por día
        del último ${r.days ? `${r.days === 30 ? 'mes' : `${r.days} días`}` : 'mes'}. Cada una se puede restaurar sola.</p>
      ${r.backups.length ? `<ul class="cloud-list">${r.backups.map((b) => `
        <li class="cloud-item">
          <span><strong>${esc(fmtDateTime(b.createdAt))}</strong>
            <small class="muted">${esc(b.device || '')} · ${b.changes == null ? 'completa' : `${b.changes} cambio(s)`} · ${b.projects} proyecto(s) · ${b.files} archivo(s) · ${fmtSize(b.filesBytes + b.dataBytes)}</small></span>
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
        restoreDone(await restoreCloudBackup(item.id, (m, f) => pt.update(m, f)), pt);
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
