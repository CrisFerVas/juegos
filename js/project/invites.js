// Invitaciones a un proyecto (nº 251, modo equipo): cada una es para un email y lleva el rol que elige el administrador. Se envía por
// correo y, además, su enlace personal se puede copiar: solo sirve para la cuenta de ese email.
import { esc, modal, toast } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { api, acceptInvite, declineInvite, myInvites, syncNow, ROLE_LABELS } from '../core/sync.js';

const ROLE_INFO = {
  miembro: ['Miembro', 'Crea y edita tareas, planos y equipo.'],
  seguidor: ['Seguidor', 'Solo mira: no puede cambiar nada.'],
  admin: ['Administrador', 'Cambia todo, también los ajustes y quién tiene acceso.'],
};
const roleName = (role) => (ROLE_LABELS[role] || role).split(' (')[0];
const inviteUrl = (token) => `${location.origin}${location.pathname}#/invite/${token}`;

export async function copyInvite(token) {
  try {
    await navigator.clipboard.writeText(inviteUrl(token));
    toast('Enlace copiado', 'ok', { important: true, key: 'invite-link' });
  } catch {
    prompt('Copia el enlace:', inviteUrl(token));
  }
}
export const sendInvite = (projectId, email, role) => api(`/projects/${projectId}/access`, { method: 'POST', body: { email, role } });

/** Ventana «Invitar al proyecto»: correo + rol. Al enviarla, enseña cómo quedó y el botón para copiar el enlace. */
export function inviteDialog(project, { onDone } = {}) {
  const m = modal({
    title: 'Invitar al proyecto',
    sheet: true,
    body: `
      <p class="inv-project">${icon('folder', 18)} <strong>${esc(project.name)}</strong></p>
      <label class="field"><span>Correo de la persona</span>
        <input name="email" type="email" inputmode="email" autocomplete="off" placeholder="nombre@empresa.com" required /></label>
      <fieldset class="inv-roles"><legend>Rol en este proyecto</legend>
        ${Object.entries(ROLE_INFO).map(([id, [name, can]]) => `
          <label class="inv-role"><input type="radio" name="role" value="${id}" ${id === 'miembro' ? 'checked' : ''} />
            <span><strong>${name}</strong><span class="muted small">${can}</span></span></label>`).join('')}
      </fieldset>
      <p class="muted small">Solo verá este proyecto y no podrá cambiar su rol.</p>
      <p class="auth-error" data-err hidden></p>`,
    submitLabel: 'Enviar invitación',
    onSubmit: async (v, form) => {
      const err = form.querySelector('[data-err]');
      const btn = form.querySelector('[type=submit]');
      err.hidden = true;
      btn.disabled = true;
      try {
        const inv = await sendInvite(project.id, v.email.trim(), v.role);
        onDone?.();
        setTimeout(() => sentDialog(project, inv), 120);
        return true;
      } catch (e) {
        err.textContent = !e.status ? 'Sin conexión: conéctate a internet para invitar.'
          : e.status === 404 ? 'El proyecto aún se está subiendo al servidor. Inténtalo en unos segundos.' : e.message;
        err.hidden = false;
        return false;
      } finally {
        btn.disabled = false;
      }
    },
  });
  return m;
}

function sentDialog(project, inv) {
  const { el } = modal({
    title: inv.sent ? 'Invitación enviada' : 'Invitación creada',
    sheet: true,
    body: `
      <div class="inv-sent">
        <p><strong>${esc(inv.email)}</strong> entrará en «${esc(project.name)}» como <strong>${esc(roleName(inv.role))}</strong>.</p>
        <p class="muted">${inv.sent ? 'Le hemos enviado un correo con el enlace. Si no lo ve, que revise la carpeta de spam; también puedes pasárselo tú.'
          : inv.mail ? 'El correo no se pudo enviar ahora. Pásale tú este enlace:' : 'Cópiale este enlace para que entre:'}</p>
        <div class="inv-actions">
          <button type="button" class="btn btn-primary" data-inv="copy">${icon('list', 18)} Copiar enlace</button>
        </div>
        <p class="muted small">El enlace es personal: solo funciona con ese correo. Caduca en 7 días.</p>
      </div>`,
  });
  el.querySelector('[data-inv=copy]').addEventListener('click', () => copyInvite(inv.token));
}

/** Invitaciones que me han enviado, en la pantalla de inicio: unirse o rechazar. Sin conexión no se muestra nada. */
export async function mountMyInvites(box) {
  let list;
  try {
    list = await myInvites();
  } catch {
    return;
  }
  if (!box.isConnected) return;
  box.innerHTML = list.map((i) => `
    <section class="card inv-card">
      <div><strong>${esc(i.projectName)}</strong>
        <p class="muted small">${i.invitedBy ? `${esc(i.invitedBy)} te invita` : 'Te invitan'} como ${esc(roleName(i.role))}.</p></div>
      <div class="inv-actions">
        <button type="button" class="btn btn-sm" data-decline="${esc(i.token)}">Rechazar</button>
        <button type="button" class="btn btn-primary btn-sm" data-accept="${esc(i.token)}">Unirme</button>
      </div>
    </section>`).join('');
  const act = (attr, fn) => box.querySelectorAll(`[data-${attr}]`).forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await fn(b.dataset[attr]);
    } catch (err) {
      toast(err.status ? err.message : 'Sin conexión: inténtalo cuando tengas internet', 'error');
      mountMyInvites(box);
    }
  }));
  act('accept', async (token) => {
    const r = await acceptInvite(token);
    await syncNow();
    location.hash = `#/p/${r.project.id}`;
  });
  act('decline', async (token) => {
    await declineInvite(token);
    mountMyInvites(box);
  });
}
