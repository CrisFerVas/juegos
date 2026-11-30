// Configuración de la app (no de un proyecto): perfil, apariencia, fotos y cámara, avisos, copia de seguridad,
// almacenamiento, sincronización, versión y restablecer. Ruta: #/config o #/config/<sección>.
import { db } from '../db.js';
import { syncSelfMember } from '../profile.js';
import { esc, toast, confirmDialog, userName, setUserName, userProfile, setUserProfile, MEMBER_COLORS, initials } from '../ui.js';
import { icon } from '../icons.js';
import { appIcon } from '../appicons.js';
import { session, syncNow } from '../sync.js';
import { photoQuality, setPhotoQuality } from '../media.js';
import { FLASH_MODES } from '../camera.js';
import { stampSettings, setStampSettings, stampLines } from '../photostamp.js';
import { renderThemeCard, renderReminders } from './settings.js';
import { renderBackupCard, fmtBytes } from '../backupui.js';
import { resetPrefs } from '../prefs.js';
import { renderDiagnostics } from './diagnostics.js';
import { renderNews, renderFeedback } from './feedback.js';
import { TUTORIALS, openTutorial, tutorialSeen, autoTutorials, setAutoTutorials, resetTutorials } from '../tutorials.js';

/** Secciones (también son las opciones del menú ⚙ de la barra). */
export const CONFIG_SECTIONS = [
  { id: 'perfil', label: 'Perfil', icon: 'account', desc: 'Tu nombre en comentarios e historial' },
  { id: 'apariencia', label: 'Apariencia y temas', icon: 'palette', desc: 'Modo claro u oscuro y colores' },
  { id: 'fotos', label: 'Fotos y cámara', icon: 'camera', desc: 'Calidad de las fotos y flash' },
  { id: 'avisos', label: 'Avisos de tareas', icon: 'alert', desc: 'Recordatorios de pendientes' },
  { id: 'copia', label: 'Copia de seguridad', icon: 'upload', desc: 'Guarda y recupera todos tus datos' },
  { id: 'tutoriales', label: 'Tutoriales', icon: 'star', desc: 'Guías de cada función de la app' },
  { id: 'novedades', label: 'Novedades', icon: 'star', desc: 'Lo nuevo de cada versión: ¿funciona?' },
  { id: 'comentarios', label: 'Enviar comentarios', icon: 'star', desc: 'Cuenta un fallo o una idea' },
  { id: 'almacenamiento', label: 'Almacenamiento', icon: 'layers', desc: 'Espacio que ocupa la app' },
  { id: 'diagnostico', label: 'Diagnóstico', icon: 'alert', desc: 'Errores registrados e informe' },
  { id: 'acerca', label: 'Acerca de la app', icon: 'settings', desc: 'Versión y actualizaciones' },
  { id: 'restablecer', label: 'Restablecer la app', icon: 'undo', desc: 'Configuración como recién instalada', danger: true },
];

/** Versión instalada (nombre de la caché del service worker, p. ej. «v47»). */
export const appVersion = async () => {
  try {
    const keys = (await caches.keys()).filter((k) => /^obraplan-v\d+$/.test(k)).sort((a, b) => Number(b.slice(10)) - Number(a.slice(10)));
    if (keys[0]) return keys[0].replace('obraplan-', '');
  } catch {
    /* sin Cache API */
  }
  // Sin service worker instalado (p. ej. primera visita): se lee del propio sw.js
  try {
    const m = (await (await fetch('sw.js', { cache: 'no-store' })).text()).match(/obraplan-(v\d+)/);
    if (m) return `${m[1]} (sin instalar)`;
  } catch {
    /* sin conexión */
  }
  return '—';
};

export async function renderAppSettings(view, section = '') {
  const server = session.mode === 'server';
  const profile = userProfile();
  // Cada opción abre solo su ventana (nº 124). Sin sección: en el teléfono, el índice de opciones; en PC, la primera
  // (la columna de secciones de la izquierda hace de índice).
  if (!CONFIG_SECTIONS.some((s) => s.id === section)) section = '';
  if (!section && matchMedia('(min-width: 901px)').matches) section = CONFIG_SECTIONS[0].id;
  const current = CONFIG_SECTIONS.find((s) => s.id === section);
  const intro = `Ajustes de la app para ti. ${server ? 'Se guardan en tu cuenta y se aplican en todos tus dispositivos.' : 'Se guardan en este dispositivo y viajan en la copia de seguridad.'}`;
  if (!current) {
    view.innerHTML = `
      <div class="page-head"><div>
        <a href="#/" class="muted small back-link">${icon('back', 16)} Proyectos</a>
        <h1>Configuración</h1>
        <p class="muted">${intro}</p>
      </div></div>
      <nav class="config-index" aria-label="Configuración de la app">
        ${CONFIG_SECTIONS.map((s) => `${s.danger ? '<hr />' : ''}<a href="#/config/${s.id}" class="config-index-item ${s.danger ? 'danger' : ''}">
          ${appIcon(s.id, 40)}<span><strong>${s.label}</strong><small>${s.desc}</small></span>${icon('chevronRight', 18)}</a>`).join('')}
      </nav>`;
    return;
  }
  view.innerHTML = `
    <div class="page-head config-head"><div>
      <a href="#/config" class="muted small back-link config-back">${icon('back', 16)} Configuración</a>
      <a href="#/" class="muted small back-link config-back-home">${icon('back', 16)} Proyectos</a>
      <h1 class="config-title">${appIcon(section, 34)}<span>${current.label}</span></h1>
      <p class="muted config-intro">${intro}</p>
    </div></div>
    <div class="config-layout config-single" data-section="${section}">
      <nav class="config-nav" aria-label="Secciones">
        ${CONFIG_SECTIONS.map((s) => `<a href="#/config/${s.id}" class="${s.id === section ? 'on' : ''} ${s.danger ? 'danger' : ''}" data-sec="${s.id}">${appIcon(s.id, 26)}<span>${s.label}</span></a>`).join('')}
      </nav>
      <div class="config-sections">
        <section class="card config-card" id="sec-perfil">
          <h3>${appIcon('perfil', 30)} Perfil</h3>
          <p class="muted small">Tus datos de contacto, los mismos que se piden a cada colaborador. Tu nombre aparece en comentarios,
            fotos, anotaciones y en el historial; con el email y el teléfono el resto del equipo puede ubicarte.</p>
          <form id="user-form" class="profile-form">
            <div class="profile-preview" aria-live="polite">
              <span class="profile-avatar" id="profile-avatar"></span>
              <span><strong id="profile-name"></strong><small id="profile-sub"></small><small class="muted">Así te verán en Equipo, Tareas y el Panel</small></span>
            </div>
            <label class="field"><span>Nombre *</span><input name="name" required value="${esc(server ? session.user.name : userName() === 'Yo' ? '' : userName())}" ${server ? 'readonly' : ''} autocomplete="name" /></label>
            <div class="row2">
              <label class="field"><span>Cargo</span><input name="role" value="${esc(profile.role)}" placeholder="Ej. Encargado, Supervisor HVAC" autocomplete="organization-title" /></label>
              <label class="field"><span>Empresa</span><input name="company" value="${esc(profile.company)}" autocomplete="organization" /></label>
            </div>
            <div class="row2">
              <label class="field"><span>Email</span><input type="email" name="email" value="${esc(server ? session.user.email : profile.email)}" ${server ? 'readonly' : ''} autocomplete="email" inputmode="email" /></label>
              <label class="field"><span>Teléfono</span><input type="tel" name="phone" value="${esc(profile.phone)}" autocomplete="tel" inputmode="tel" placeholder="Ej. +51 987 654 321" /></label>
            </div>
            <div class="field"><span>Color</span>
              <div class="colors">${MEMBER_COLORS.map((c) => `<label><input type="radio" name="color" value="${c}" ${c === (profile.color || MEMBER_COLORS[0]) ? 'checked' : ''} /><span style="background:${c}"></span></label>`).join('')}</div>
            </div>
            <label class="check"><input type="checkbox" name="inTeams" ${profile.inTeams ? 'checked' : ''} /> Aparecer con estos datos en el Equipo de todos mis proyectos</label>
            ${server ? '<p class="muted small">El nombre y el email son los de tu cuenta: se cambian en <a href="#/account">Mi cuenta</a>.</p>' : ''}
            <div class="row-gap"><button class="btn btn-primary">Guardar</button></div>
          </form>
        </section>

        <section class="card config-card" id="sec-apariencia">
          <h3>${appIcon('apariencia', 30)} Apariencia y temas</h3>
          <div id="theme-body"></div>
        </section>

        <section class="card config-card" id="sec-fotos">
          <h3>${appIcon('fotos', 30)} Fotos y cámara</h3>
          <p class="pop-title">Calidad de las fotos</p>
          <div class="seg-choice" role="group" aria-label="Calidad de las fotos">
            <button type="button" data-q="original" class="${photoQuality() === 'original' ? 'on' : ''}">Original</button>
            <button type="button" data-q="optimized" class="${photoQuality() === 'optimized' ? 'on' : ''}">Optimizada</button>
          </div>
          <p class="muted small" id="photo-quality-help"></p>
          <p class="pop-title" style="margin-top:12px">Flash al abrir la cámara</p>
          <div class="seg-choice" role="group" aria-label="Flash por defecto">
            ${FLASH_MODES.map((m) => `<button type="button" data-flash="${m.id}">${{ off: 'Apagado', flash: 'Al disparar', torch: 'Siempre' }[m.id]}</button>`).join('')}
          </div>
          <p class="pop-title" style="margin-top:12px">Sello en las fotos</p>
          <label class="check-label stamp-opt"><input type="checkbox" id="stamp-on" ${stampSettings().on ? 'checked' : ''} />
            <span>Imprimir fecha y hora en las fotos de la cámara <small class="muted">Las de la galería no se sellan (su fecha no sería la de la foto).</small></span></label>
          <div class="stamp-sub" id="stamp-sub">
            <label class="check-label"><input type="checkbox" data-stamp="project" ${stampSettings().project ? 'checked' : ''} /> Nombre del proyecto</label>
            <label class="check-label"><input type="checkbox" data-stamp="author" ${stampSettings().author ? 'checked' : ''} /> Mi nombre</label>
            <label class="check-label"><input type="checkbox" data-stamp="gps" ${stampSettings().gps ? 'checked' : ''} /> Ubicación GPS <small class="muted">(el teléfono pedirá permiso)</small></label>
            <div class="stamp-preview" aria-hidden="true"><div class="stamp-preview-band" id="stamp-preview"></div></div>
          </div>
          <p class="muted small">Videos adjuntos: se reducen a 720p y 30 fps para que pesen poco.</p>
          <button type="button" class="btn btn-sm" id="forget-cams">Volver a detectar las cámaras del teléfono</button>
        </section>

        <section class="card config-card" id="sec-avisos">
          <h3>${appIcon('avisos', 30)} Avisos de tareas</h3>
          <div id="reminders-body"><p class="muted small">Cargando...</p></div>
        </section>

        <section class="card config-card" id="sec-copia">
          <h3>${appIcon('copia', 30)} Copia de seguridad</h3>
          ${server ? '<p class="muted small">Con tu cuenta del servidor, todos los datos se copian en él cada vez que hay conexión.</p><button type="button" class="btn btn-sm" id="sync-now">Sincronizar ahora</button><hr />' : ''}
          <div id="backup-body"></div>
          <hr />
          <p class="muted small">También puedes exportar un proyecto concreto desde sus Ajustes (archivo .json) e importarlo en la lista de proyectos.</p>
        </section>

        <section class="card config-card" id="sec-tutoriales">
          <h3>${appIcon('tutoriales', 30)} Tutoriales</h3>
          <p class="muted small">Guías cortas de cada función. Toca una para verla cuando quieras. Si lo prefieres, puedes
            hacer que cada una salga sola la primera vez que usas su función.</p>
          <div class="tut-list" id="tut-list"></div>
          <label class="check"><input type="checkbox" id="tut-auto" ${autoTutorials() ? 'checked' : ''} /> Mostrar cada tutorial la primera vez que uso una función</label>
          <button type="button" class="btn btn-sm" id="tut-reset" style="margin-top:10px">Mostrarlos otra vez al usar cada función</button>
        </section>

        <section class="card config-card" id="sec-novedades">
          <h3>${appIcon('novedades', 30)} Novedades</h3>
          <div id="news-body"></div>
        </section>

        <section class="card config-card" id="sec-comentarios">
          <h3>${appIcon('comentarios', 30)} Enviar comentarios</h3>
          <div id="feedback-body"></div>
        </section>

        <section class="card config-card" id="sec-almacenamiento">
          <h3>${appIcon('almacenamiento', 30)} Almacenamiento</h3>
          <div id="storage-body"><p class="muted small">Calculando...</p></div>
        </section>

        <section class="card config-card" id="sec-diagnostico">
          <h3>${appIcon('diagnostico', 30)} Diagnóstico</h3>
          <div id="diag-body"><p class="muted small">Cargando...</p></div>
        </section>

        <section class="card config-card" id="sec-acerca">
          <h3>${appIcon('acerca', 30)} Acerca de la app</h3>
          <dl class="kv">
            <dt>Versión</dt><dd id="app-version">…</dd>
            <dt>Modo</dt><dd>${server ? `Equipo (servidor) · ${esc(session.user?.email || '')}` : 'Local: los datos están en este dispositivo'}</dd>
            <dt>Instalada como app</dt><dd>${matchMedia('(display-mode: standalone)').matches ? 'Sí' : 'No (en el navegador)'}</dd>
          </dl>
          <button type="button" class="btn btn-sm" id="check-update">Buscar actualizaciones</button>
        </section>

        <section class="card config-card config-danger" id="sec-restablecer">
          <h3>${appIcon('restablecer', 30)} Restablecer la app</h3>
          <p class="small">Vuelve a dejar la configuración como en una <strong>instalación nueva</strong>: tema, fotos y flash,
            avisos, horario de la copia, barra del visor, herramienta de anotación y cámaras detectadas${server ? '' : ', y desconecta Google Drive'}.</p>
          <p class="small"><strong>No se borra ningún dato:</strong> proyectos, planos, fotos, videos, tareas, anotaciones y partes se quedan como están.</p>
          <button type="button" class="btn btn-danger btn-sm" id="reset-app">Restablecer la app</button>
        </section>
      </div>
    </div>`;

  // Solo se ve la ventana de la opción elegida; las demás quedan ocultas
  view.querySelectorAll('.config-card').forEach((c) => (c.hidden = c.id !== `sec-${section}`));

  // Perfil (nº 125): vista previa del círculo con las iniciales, al momento
  const pForm = view.querySelector('#user-form');
  const drawAvatar = () => {
    const name = pForm.name.value.trim();
    const av = view.querySelector('#profile-avatar');
    av.textContent = initials(name);
    av.style.background = pForm.color.value || MEMBER_COLORS[0];
    view.querySelector('#profile-name').textContent = name || 'Tu nombre';
    view.querySelector('#profile-sub').textContent = [pForm.role.value.trim(), pForm.company.value.trim()].filter(Boolean).join(' · ');
  };
  drawAvatar();
  pForm.addEventListener('input', drawAvatar);
  pForm.addEventListener('change', drawAvatar);
  view.querySelector('#user-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const name = f.name.value.trim();
    if (!name) return;
    const before = { name: userName(), ...userProfile() };
    const next = {
      role: f.role.value.trim(), company: f.company.value.trim(), email: server ? before.email : f.email.value.trim(),
      phone: f.phone.value.trim(), color: f.color.value || MEMBER_COLORS[0], inTeams: f.inTeams.checked,
    };
    if (!server) setUserName(name);
    setUserProfile(next);
    const n = next.inTeams ? await syncSelfMember(before, { name, ...next, email: server ? session.user.email : next.email }) : 0;
    toast(n ? `Perfil guardado · actualizado en el Equipo de ${n} proyecto${n > 1 ? 's' : ''}` : 'Perfil guardado', 'ok', { important: true, key: 'profile' });
  });

  // Apariencia, avisos, copia
  renderThemeCard(view.querySelector('#theme-body'));
  renderReminders(view.querySelector('#reminders-body'));
  renderBackupCard(view.querySelector('#backup-body'));
  renderNews(view.querySelector('#news-body'));
  renderFeedback(view.querySelector('#feedback-body'));
  view.querySelector('#sync-now')?.addEventListener('click', () => syncNow().then(() => toast('Sincronizado')).catch(() => toast('Sin conexión', 'error')));

  // Fotos y cámara
  const qHelp = () => {
    view.querySelector('#photo-quality-help').textContent = photoQuality() === 'original'
      ? 'Máxima resolución de la cámara, sin recomprimir (≈ 3-10 MB por foto). Ideal para ver detalles.'
      : 'Fotos reducidas a 2560 px (≈ 0,5-1 MB por foto). Ocupan menos y se suben antes con datos móviles.';
  };
  qHelp();
  view.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
    setPhotoQuality(b.dataset.q);
    view.querySelectorAll('[data-q]').forEach((x) => x.classList.toggle('on', x === b));
    qHelp();
  }));
  const flashNow = () => {
    try {
      return JSON.parse(localStorage.getItem('obraplan.flashMode')) || 'off';
    } catch {
      return 'off';
    }
  };
  const syncFlash = () => view.querySelectorAll('[data-flash]').forEach((x) => x.classList.toggle('on', x.dataset.flash === flashNow()));
  syncFlash();
  view.querySelectorAll('[data-flash]').forEach((b) => b.addEventListener('click', () => {
    try {
      localStorage.setItem('obraplan.flashMode', JSON.stringify(b.dataset.flash));
    } catch {
      /* sin almacenamiento */
    }
    syncFlash();
  }));
  // Sello en las fotos (nº 134): vista previa con lo que se imprimirá
  const drawStamp = () => {
    const s = stampSettings();
    view.querySelector('#stamp-sub').classList.toggle('off', !s.on);
    const lines = stampLines({ project: s.project ? 'Nombre del proyecto' : '', author: s.author && userName() !== 'Yo' ? userName() : '', pos: s.gps ? { lat: -12.12195, lon: -77.03031, acc: 8 } : null });
    view.querySelector('#stamp-preview').innerHTML = lines.map((t, i) => `<span class="${i ? '' : 'first'}">${esc(t)}</span>`).join('');
  };
  drawStamp();
  view.querySelector('#stamp-on').addEventListener('change', (e) => {
    setStampSettings({ on: e.target.checked });
    drawStamp();
  });
  view.querySelectorAll('[data-stamp]').forEach((cb) =>
    cb.addEventListener('change', () => {
      setStampSettings({ [cb.dataset.stamp]: cb.checked });
      // Al activar el GPS se pide el permiso enseguida (con un toque del usuario)
      if (cb.dataset.stamp === 'gps' && cb.checked) navigator.geolocation?.getCurrentPosition(() => {}, () => {}, { timeout: 8000 });
      drawStamp();
    })
  );
  view.querySelector('#forget-cams').addEventListener('click', () => {
    try {
      localStorage.removeItem('obraplan.cameraCaps');
      localStorage.removeItem('obraplan.cameraId');
    } catch {
      /* sin almacenamiento */
    }
    toast('Se volverán a detectar al abrir la cámara', 'info');
  });

  // Almacenamiento
  (async () => {
    const box = view.querySelector('#storage-body');
    const [projects, sheets, files] = await Promise.all([db.all('projects'), db.all('sheets'), db.all('files')]);
    const filesBytes = files.reduce((a, f) => a + (f.size || f.blob?.size || 0), 0);
    const byType = (re) => files.filter((f) => re.test(f.type || f.blob?.type || '')).reduce((a, f) => a + (f.size || f.blob?.size || 0), 0);
    let est = null;
    let persisted = null;
    try {
      est = await navigator.storage?.estimate();
      persisted = await navigator.storage?.persisted();
    } catch {
      /* sin API */
    }
    const pct = est?.quota ? Math.min(100, (est.usage / est.quota) * 100) : 0;
    box.innerHTML = `
      ${est ? `
        <div class="storage-bar"><span style="width:${pct.toFixed(1)}%"></span></div>
        <p class="small"><strong>${fmtBytes(est.usage || 0)}</strong> usados de ${fmtBytes(est.quota || 0)} disponibles para la app</p>` : ''}
      <dl class="kv">
        <dt>Proyectos</dt><dd>${projects.length}</dd>
        <dt>Planos</dt><dd>${sheets.length}</dd>
        <dt>Archivos (planos, fotos, videos, adjuntos)</dt><dd>${files.length} · ${fmtBytes(filesBytes)}</dd>
        <dt>Fotos e imágenes</dt><dd>${fmtBytes(byType(/^image\//))}</dd>
        <dt>Videos</dt><dd>${fmtBytes(byType(/^video\//))}</dd>
        <dt>PDF</dt><dd>${fmtBytes(byType(/pdf/))}</dd>
        <dt>Protección contra borrado</dt><dd>${persisted == null ? '—' : persisted ? '✅ Activada (Chrome no los borra aunque falte espacio)' : 'No concedida todavía'}</dd>
      </dl>
      ${persisted === false ? '<button type="button" class="btn btn-sm" id="persist">Pedir protección contra borrado</button>' : ''}`;
    box.querySelector('#persist')?.addEventListener('click', async () => {
      const ok = await navigator.storage.persist().catch(() => false);
      toast(ok ? 'Protección activada' : 'El navegador no la ha concedido (se concede sola al instalar la app y usarla a menudo)', ok ? 'ok' : 'warn');
    });
  })();

  renderDiagnostics(view.querySelector('#diag-body'));

  // Tutoriales (nº 84)
  const drawTutList = () => {
    view.querySelector('#tut-list').innerHTML = TUTORIALS.map((t) => `
      <button type="button" class="tut-item" data-open-tut="${t.id}">
        <span class="tut-ico">${icon(t.icon, 18)}</span>
        <span><strong>${esc(t.title)}</strong><small>${esc(t.summary)}</small></span>
        <span class="tut-done">${tutorialSeen(t.id) ? '✓ Visto' : `${t.steps.length} pasos`}</span>
      </button>`).join('');
  };
  drawTutList();
  view.querySelector('#tut-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-open-tut]');
    if (!b) return;
    openTutorial(b.dataset.openTut);
    // Al cerrarlo se marca como visto: se refresca la lista
    const t = setInterval(() => { if (!document.querySelector('.tut-wrap')) { clearInterval(t); if (view.isConnected) drawTutList(); } }, 400);
  });
  view.querySelector('#tut-auto').addEventListener('change', (e) => {
    setAutoTutorials(e.target.checked);
    toast(e.target.checked ? 'Los tutoriales saldrán la primera vez que uses cada función' : 'Los tutoriales ya no saldrán solos (siguen aquí)', 'ok', { key: 'tut-auto' });
  });
  view.querySelector('#tut-reset').addEventListener('click', () => {
    resetTutorials();
    setAutoTutorials(true);
    view.querySelector('#tut-auto').checked = true;
    drawTutList();
    toast('Cada tutorial volverá a salir la próxima vez que uses su función', 'ok', { key: 'tut-auto' });
  });

  // Acerca de
  appVersion().then((v) => (view.querySelector('#app-version').textContent = v));
  view.querySelector('#check-update').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      await reg?.update();
      toast(reg?.installing || reg?.waiting ? 'Hay una versión nueva: se aplicará en unos segundos' : 'Ya tienes la última versión', 'info', { key: 'update-check' });
    } catch {
      toast('No se pudo comprobar (¿sin conexión?)', 'error', { key: 'update-check' });
    } finally {
      e.target.disabled = false;
    }
  });

  // Restablecer
  view.querySelector('#reset-app').addEventListener('click', async () => {
    if (!(await confirmDialog('¿Restablecer la configuración de la app como recién instalada? Tus proyectos, planos, fotos y tareas NO se borran.', { okLabel: 'Restablecer' }))) return;
    if (!server) {
      const { disconnectDrive } = await import('../drivebackup.js');
      disconnectDrive();
    }
    await resetPrefs();
    toast('La app se ha restablecido', 'ok');
    setTimeout(() => location.reload(), 900);
  });
}

/** Menú ⚙ de la barra superior: atajos a cada sección de la configuración. */
export function appMenuHTML() {
  return `
    <div class="app-menu" role="menu">
      <p class="app-menu-title">Configuración de la app</p>
      ${CONFIG_SECTIONS.map((s) => `${s.danger ? '<hr />' : ''}<a href="#/config/${s.id}" role="menuitem" class="app-menu-item ${s.danger ? 'danger' : ''}">
        ${appIcon(s.id, 40)}<span><strong>${s.label}</strong><small>${s.desc}</small></span></a>`).join('')}
    </div>`;
}

