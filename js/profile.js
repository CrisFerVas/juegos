// Perfil de quien usa la app en el Equipo de sus proyectos (nº 125).
import { db, uid } from './db.js';
import { userName, userProfile } from './ui.js';
import { session, canEdit, currentUserId } from './sync.js';

/**
 * Pone a quien usa la app en el Equipo de cada proyecto con sus datos del Perfil (nº 125). Busca su ficha por la marca
 * `selfOf` (id de quien usa la app), por el email o por el nombre que tenía antes; si no está, la crea. Devuelve en cuántos proyectos cambió algo.
 */
export async function syncSelfMember(before, me) {
  const low = (v) => String(v || '').trim().toLowerCase();
  const meId = currentUserId(); // 'local' sin servidor; en equipo, el id de la cuenta (cada uno marca solo su ficha)
  let changed = 0;
  for (const project of await db.all('projects')) {
    if (!canEdit(project.id)) continue; // con permiso de solo lectura no se toca su Equipo
    const members = await db.byProject('members', project.id);
    const mine = members.find((m) => m.selfOf === meId) || (me.email && members.find((m) => low(m.email) === low(me.email)))
      || (before.email && members.find((m) => low(m.email) === low(before.email)))
      || members.find((m) => low(m.name) === low(before.name) && before.name !== 'Yo') || members.find((m) => low(m.name) === low(me.name));
    const data = { name: me.name, role: me.role, company: me.company, email: me.email, phone: me.phone, color: me.color };
    if (mine && Object.entries(data).every(([k, v]) => (mine[k] || '') === v) && mine.selfOf === meId) continue;
    await db.put('members', { ...(mine || { id: uid(), projectId: project.id, createdAt: Date.now() }), ...data, selfOf: meId });
    changed++;
  }
  return changed;
}

/** Al crear un proyecto, quien lo crea entra en su Equipo con los datos del Perfil (si lo tiene rellenado). */
export async function addSelfToNewProjects() {
  const name = session.mode === 'server' ? session.user?.name : userName();
  const p = userProfile();
  if (!p.inTeams || !name || name === 'Yo') return 0;
  return syncSelfMember({ name, ...p }, { name, ...p, email: session.mode === 'server' ? session.user?.email || '' : p.email, color: p.color || '#0f766e' });
}
