// ⚙ › Diagnóstico: estado del dispositivo, copias y registro de errores (js/core/errorlog.js), con un informe para copiar.
import { db } from '../core/db.js';
import { esc, toast, confirmDialog, fmtDateTime } from '../core/ui.js';
import { session } from '../core/sync.js';
import { backupState } from '../backup/backupstate.js';
import { cloudReady, cloudState } from '../backup/cloudbackup.js';
import { appVersion } from './appsettings.js';
import { LEVELS, perfLevel } from '../core/perf.js';
import { sharpTimes } from '../plans/hires.js';

const errors = () => self.ObraErrors?.list() || [];

/** Datos del dispositivo que acompañan al informe. */
export async function deviceInfo() {
  let persisted = null;
  let est = null;
  try {
    persisted = await navigator.storage?.persisted();
    est = await navigator.storage?.estimate();
  } catch {
    /* sin API */
  }
  const [projects, sheets, tasks, files] = await Promise.all(['projects', 'sheets', 'tasks', 'files'].map((s) => db.all(s).then((l) => l.length).catch(() => '?')));
  const last = lastBackupAt();
  return {
    Versión: await appVersion(),
    Modo: session.mode === 'server' ? 'Equipo (servidor)' : 'Local',
    'Instalada como app': matchMedia('(display-mode: standalone)').matches ? 'Sí' : 'No',
    Conexión: navigator.onLine ? 'Con conexión' : 'Sin conexión',
    Pantalla: `${screen.width}×${screen.height} @${devicePixelRatio}x`,
    Rendimiento: `${LEVELS[perfLevel()]} (${navigator.hardwareConcurrency || '?'} núcleos, ${navigator.deviceMemory || '?'} GB)`,
    'Nitidez del último plano': sharpTimes.ready ? `listo en ${(sharpTimes.ready / 1000).toFixed(1).replace('.', ',')} s (${sharpTimes.map}) · dibujo ${sharpTimes.draw} ms` : '—',
    'Espacio usado': est ? `${Math.round((est.usage || 0) / 1048576)} MB de ${Math.round((est.quota || 0) / 1048576)} MB` : '—',
    'Protección contra borrado': persisted == null ? '—' : persisted ? 'Sí' : 'No',
    Datos: `${projects} proyectos · ${sheets} planos · ${tasks} tareas · ${files} archivos`,
    'Última copia': last ? fmtDateTime(last) : 'Nunca',
    'Copia en el servidor': cloudReady() ? `Conectada${cloudState().lastBackup ? ` · última ${fmtDateTime(cloudState().lastBackup)}` : ''}` : 'No conectada',
  };
}

/** Fecha de la última copia de seguridad (en el dispositivo o en el servidor), o 0 si nunca. */
export function lastBackupAt() {
  const st = backupState();
  return Math.max(st.lastDevice || 0, cloudState().lastBackup || 0);
}

export async function renderDiagnostics(box) {
  const info = await deviceInfo();
  const list = errors().slice().reverse();
  box.innerHTML = `
    <dl class="kv">${Object.entries(info).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(String(v))}</dd>`).join('')}</dl>
    <h4 class="diag-title">Errores registrados <span class="pill">${list.length}</span></h4>
    ${list.length ? `<ul class="diag-list">${list.map((e) => `
      <li>
        <details>
          <summary><span class="diag-when">${esc(fmtDateTime(e.at))}${e.count > 1 ? ` · ×${e.count}` : ''}</span>
            <strong>${esc(e.where)}</strong><span class="diag-msg">${esc(e.msg)}</span></summary>
          <pre>${esc([e.extra, e.hash && `Pantalla: ${e.hash}`, e.stack].filter(Boolean).join('\n'))}</pre>
        </details>
      </li>`).join('')}</ul>` : '<p class="muted small">No se ha registrado ningún error en este dispositivo.</p>'}
    <p class="muted small">Si algo no funciona, pulsa «Copiar informe» y pégalo en el mensaje donde lo cuentas: incluye la versión, el
      dispositivo y los errores (no incluye tus planos, fotos ni el texto de tus tareas).</p>
    <div class="actions">
      <button type="button" class="btn btn-primary btn-sm" id="diag-copy">Copiar informe</button>
      ${list.length ? '<button type="button" class="btn btn-sm" id="diag-clear">Borrar registro</button>' : ''}
    </div>`;

  box.querySelector('#diag-copy').addEventListener('click', async () => {
    const text = self.ObraErrors?.report(info) || '';
    try {
      await navigator.clipboard.writeText(text);
      toast('Informe copiado: pégalo en tu mensaje', 'ok');
    } catch {
      // Sin portapapeles (p. ej. sin HTTPS): se muestra para copiarlo a mano
      const pre = document.createElement('textarea');
      pre.className = 'diag-report';
      pre.readOnly = true;
      pre.value = text;
      box.append(pre);
      pre.select();
      toast('Selecciona y copia el informe que aparece abajo', 'info');
    }
  });
  box.querySelector('#diag-clear')?.addEventListener('click', async () => {
    if (!(await confirmDialog('¿Borrar el registro de errores de este dispositivo?', { okLabel: 'Borrar', danger: false }))) return;
    self.ObraErrors?.clear();
    renderDiagnostics(box);
  });
}
