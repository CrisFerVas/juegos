import { db, uid, statusOf } from '../core/db.js';
import { esc, modal, toast, confirmDialog, avatar, initials, fmtDateTime, MEMBER_COLORS } from '../core/ui.js';
import { session, api, isAdmin, syncNow, ROLE_LABELS } from '../core/sync.js';
import { icon } from '../core/icons.js';
import { inviteDialog, sendInvite, shareInvite, copyInvite, canShareInvite } from '../project/invites.js';

export function renderTeam(view, ctx) {
  ctx.onTaskChanged = null;
  const { members, tasks } = ctx;
  const companies = [...new Set(members.map((m) => m.company).filter(Boolean))];

  view.innerHTML = `
    <div class="page-head">
      <div><h1 class="sec-title">Equipo</h1><p class="muted">${members.length} persona(s) · ${companies.length} empresa(s)</p></div>
      <div class="actions"><button class="btn btn-primary write" id="add">+ Añadir persona</button></div>
    </div>
    ${members.length === 0 ? `
      <div class="empty"><div class="empty-icon">${icon('team', 40)}</div><h2>Añade a tu equipo</h2>
      <p class="muted">Jefes de obra, encargados, subcontratas... Podrás asignarles tareas.</p></div>` : `
    <div class="grid cards">
      ${members.map((m) => {
        const mine = tasks.filter((t) => t.assigneeId === m.id);
        const open = mine.filter((t) => statusOf(t.status).open).length;
        return `
        <article class="card member-card">
          ${avatar(m, 'lg')}
          <div class="member-info">
            <strong>${esc(m.name)}</strong>
            <span class="muted small">${esc(m.role || '')}${m.role && m.company ? ' · ' : ''}${esc(m.company || '')}</span>
            ${m.email ? `<a class="small link" href="mailto:${esc(m.email)}">${esc(m.email)}</a>` : ''}
            ${m.phone ? `<a class="small link" href="tel:${esc(m.phone)}">${esc(m.phone)}</a>` : ''}
            <span class="small"><strong>${open}</strong> abiertas · ${mine.length} en total</span>
          </div>
          <button class="icon-btn write" data-edit="${m.id}" aria-label="Editar">✎</button>
        </article>`;
      }).join('')}
    </div>`}
    ${session.mode !== 'server' ? `
    <section class="card invite-card">
      <div><h3>Invitar a alguien</h3>
        <p class="muted small">Envía una copia del proyecto con un enlace o un código QR: la otra persona la abre en su PlanMark.</p></div>
      <button type="button" class="btn btn-primary" id="share-project">Compartir proyecto</button>
    </section>` : ''}
    ${session.mode === 'server' ? `
    <section class="card access-card" id="access">
      <h3>Acceso al proyecto</h3>
      <p class="muted small">Cargando...</p>
    </section>` : ''}`;

  if (session.mode === 'server') renderAccess(view.querySelector('#access'), ctx);
  view.querySelector('#add').addEventListener('click', () => memberForm(ctx));
  view.querySelector('#share-project')?.addEventListener('click', () => import('../backup/shareproject.js').then((m) => m.shareProjectDialog(ctx.project)));
  view.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => memberForm(ctx, ctx.member(b.dataset.edit))));
}

function memberForm(ctx, member) {
  const m = member || { color: MEMBER_COLORS[ctx.members.length % MEMBER_COLORS.length] };
  const { el, close } = modal({
    title: member ? 'Editar persona' : 'Añadir persona',
    body: `
      <label class="field"><span>Nombre *</span><input name="name" required value="${esc(m.name || '')}" /></label>
      <div class="row2">
        <label class="field"><span>Rol</span><input name="role" value="${esc(m.role || '')}" placeholder="Ej. Encargado" /></label>
        <label class="field"><span>Empresa</span><input name="company" value="${esc(m.company || '')}" /></label>
      </div>
      <div class="row2">
        <label class="field"><span>Email</span><input type="email" name="email" value="${esc(m.email || '')}" /></label>
        <label class="field"><span>Teléfono</span><input type="tel" name="phone" value="${esc(m.phone || '')}" /></label>
      </div>
      ${member ? '<hr /><button type="button" class="btn btn-danger btn-sm" id="del">Eliminar del equipo</button>' : ''}`,
    submitLabel: member ? 'Guardar' : 'Añadir',
    onSubmit: async (v) => {
      await db.put('members', {
        ...m,
        id: m.id || uid(),
        projectId: ctx.project.id,
        name: v.name.trim(),
        role: v.role.trim(),
        company: v.company.trim(),
        email: v.email.trim(),
        phone: v.phone.trim(),
        color: m.color,
        createdAt: m.createdAt || Date.now(),
      });
      toast(member ? 'Cambios guardados' : 'Persona añadida');
      ctx.rerender();
    },
  });
  el.querySelector('#del')?.addEventListener('click', async () => {
    const assigned = ctx.tasks.filter((t) => t.assigneeId === member.id);
    if (!(await confirmDialog(`¿Eliminar a ${member.name}?${assigned.length ? ` Sus ${assigned.length} tarea(s) quedarán sin asignar.` : ''}`))) return;
    for (const t of assigned) {
      t.assigneeId = '';
      await db.put('tasks', t);
    }
    await db.del('members', member.id);
    close();
    toast('Persona eliminada');
    ctx.rerender();
  });
}

// ---------- Accesos (modo servidor) ----------
const roleOptions = (selected) =>
  Object.entries(ROLE_LABELS).map(([v, l]) => `<option value="${v}" ${v === selected ? 'selected' : ''}>${esc(l.split(' (')[0])}</option>`).join('');

async function renderAccess(el, ctx) {
  const pid = ctx.project.id;
  const admin = isAdmin(pid);
  let data;
  try {
    data = await api(`/projects/${pid}/access`);
  } catch (err) {
    if (err.status === 404) setTimeout(() => el.isConnected && renderAccess(el, ctx), 2500); // recién creado: se reintenta solo
    el.innerHTML = `<h3>Acceso al proyecto</h3><p class="muted small">${
      err.status === 404 ? 'El proyecto aún se está subiendo al servidor. Aparecerá aquí en unos segundos.' : 'Conéctate a internet para ver y gestionar quién tiene acceso.'
    }</p>`;
    return;
  }
  const now = Date.now();
  el.innerHTML = `
    <div class="access-head"><h3>Acceso al proyecto</h3>
      ${admin ? `<button type="button" class="btn btn-primary" id="invite">${icon('plus', 18)} Invitar</button>` : ''}</div>
    <p class="muted small">Personas que pueden abrir este proyecto. ${admin ? 'El rol lo decides tú; nadie puede cambiar el suyo ni quitar al propietario.' : 'Los roles los asigna quien administra el proyecto.'}</p>
    <ul class="access-list">
      ${data.members.map((m) => {
        const me = m.userId === session.user.id;
        return `
        <li>
          <span class="avatar avatar-sm">${esc(initials(m.name))}</span>
          <div class="access-who"><strong>${esc(m.name)}${me ? ' <span class="muted small">(tú)</span>' : ''}</strong><span class="muted small">${esc(m.email)}</span></div>
          ${admin && !me && !m.owner
            ? `<select data-role="${m.userId}" aria-label="Rol de ${esc(m.name)}">${roleOptions(m.role)}</select>
               <button class="icon-btn" data-revoke="${m.userId}" aria-label="Quitar acceso a ${esc(m.name)}" title="Quitar acceso">✕</button>`
            : `<span class="pill">${m.owner ? 'Propietario' : esc(ROLE_LABELS[m.role].split(' (')[0])}</span>`}
        </li>`;
      }).join('')}
      ${data.invitations.map((i) => `
        <li class="pending">
          <span class="avatar avatar-sm avatar-empty">@</span>
          <div class="access-who"><strong>${esc(i.email)}</strong><span class="muted small">${esc(ROLE_LABELS[i.role].split(' (')[0])} · ${
            i.expires_at < now ? '<span class="text-danger">invitación caducada</span>' : `invitación pendiente, caduca el ${esc(fmtDateTime(i.expires_at))}`}</span></div>
          ${admin ? `
          <div class="access-inv">
            ${i.expires_at < now ? '' : `<button type="button" class="btn btn-sm" data-link="${esc(i.email)}">${canShareInvite() ? 'Compartir enlace' : 'Copiar enlace'}</button>`}
            ${data.mail || i.expires_at < now ? `<button type="button" class="btn btn-sm" data-resend="${esc(i.email)}">${data.mail ? 'Reenviar' : 'Renovar'}</button>` : ''}
            <button class="icon-btn" data-uninvite="${esc(i.email)}" aria-label="Anular la invitación de ${esc(i.email)}" title="Anular invitación">✕</button>
          </div>` : ''}
        </li>`).join('')}
    </ul>`;

  const refresh = async () => {
    await syncNow();
    renderAccess(el, ctx);
  };
  const run = async (fn, okMsg) => {
    try {
      await fn();
      if (okMsg) toast(okMsg);
    } catch (err) {
      toast(err.status ? err.message : 'Sin conexión: inténtalo cuando tengas internet', 'error');
    }
    refresh();
  };
  const invitation = (email) => data.invitations.find((i) => i.email === email);

  el.querySelector('#invite')?.addEventListener('click', () => inviteDialog(ctx.project, { onDone: () => renderAccess(el, ctx) }));
  el.querySelectorAll('[data-role]').forEach((sel) =>
    sel.addEventListener('change', () => run(() => api(`/projects/${pid}/access/${sel.dataset.role}`, { method: 'PATCH', body: { role: sel.value } }), 'Rol actualizado'))
  );
  el.querySelectorAll('[data-revoke]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!(await confirmDialog('¿Quitar el acceso a esta persona? Dejará de ver el proyecto.', { okLabel: 'Quitar acceso' }))) return;
      run(() => api(`/projects/${pid}/access/${b.dataset.revoke}`, { method: 'DELETE' }), 'Acceso retirado');
    })
  );
  el.querySelectorAll('[data-link]').forEach((b) =>
    b.addEventListener('click', () => {
      const inv = invitation(b.dataset.link);
      if (canShareInvite()) shareInvite(ctx.project, inv);
      else copyInvite(inv.token);
    })
  );
  el.querySelectorAll('[data-resend]').forEach((b) =>
    b.addEventListener('click', () => {
      b.disabled = true;
      run(async () => {
        const inv = await sendInvite(pid, b.dataset.resend, invitation(b.dataset.resend).role);
        if (inv.mail && !inv.sent) toast('El correo no se pudo enviar. Comparte tú el enlace.', 'error');
        else toast(inv.sent ? `Invitación reenviada a ${inv.email}` : 'Invitación renovada: comparte el enlace nuevo', 'ok', { important: true });
      });
    })
  );
  el.querySelectorAll('[data-uninvite]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!(await confirmDialog(`¿Anular la invitación de ${b.dataset.uninvite}? Su enlace dejará de funcionar.`, { okLabel: 'Anular invitación' }))) return;
      run(() => api(`/projects/${pid}/access/invitations/${encodeURIComponent(b.dataset.uninvite)}`, { method: 'DELETE' }), 'Invitación anulada');
    })
  );
}
