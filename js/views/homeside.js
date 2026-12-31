// Inicio en PC (nº 282): menú lateral con lo de todos los proyectos, cifras y «Para atender». En el teléfono no se ve nada de esto
// (el CSS del nº 282 lo oculta): allí el inicio sigue siendo la lista de proyectos.

import { db, statusOf, isOverdue, todayISO } from '../core/db.js';
import { esc, fmtDate, fmtDateTime } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { session, currentUserId } from '../core/sync.js';
import { lastBackupAt } from './diagnostics.js';

const SIDE_PROJECTS = 10; // los más recientes; el resto, en la lista de proyectos
const ATTEND = 6;

/** Proyectos (el más reciente primero), tareas y planos de todos, sin lo que está en la papelera. */
export async function homeData() {
  const [projects, tasks, sheets, members] = await Promise.all([db.all('projects'), db.all('tasks'), db.all('sheets'), db.all('members')]);
  projects.sort((a, b) => b.updatedAt - a.updatedAt);
  const ids = new Set(projects.map((p) => p.id));
  return { projects, members, tasks: tasks.filter((t) => !t.trashedAt && ids.has(t.projectId)), sheets: sheets.filter((s) => !s.trashedAt && ids.has(s.projectId)) };
}

/** Primero lo vencido, luego por fecha; sin fecha, por prioridad y lo más nuevo. */
const byUrgency = (a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.status.localeCompare(b.status) || b.updatedAt - a.updatedAt;

/** Filtros de tareas de todos los proyectos. «Mis tareas» solo con servidor: sin él, quien usa la app no tiene cuenta. */
export function taskGroups({ tasks, members }) {
  const open = tasks.filter((t) => statusOf(t.status).open).sort(byUrgency);
  const email = (session.user?.email || '').toLowerCase();
  const me = session.mode === 'server' ? new Set(members.filter((m) => m.selfOf === currentUserId() || (email && (m.email || '').toLowerCase() === email)).map((m) => m.id)) : null;
  return [
    me && { id: 'mias', label: 'Mis tareas', icon: 'star', list: open.filter((t) => me.has(t.assigneeId)) },
    { id: 'abiertas', label: 'Tareas abiertas', icon: 'tasks', list: open },
    { id: 'vencidas', label: 'Vencidas', icon: 'alert', late: true, list: open.filter(isOverdue) },
    { id: 'verificar', label: 'Por verificar', icon: 'check', list: tasks.filter((t) => t.status === 'done').sort((a, b) => b.updatedAt - a.updatedAt) },
  ].filter(Boolean);
}

/** «Venció ayer», «Vence hoy», «Vence el lunes»…; sin fecha, su estado. */
export function dueText(t) {
  const st = statusOf(t.status);
  if (!t.dueDate || !st.open) return st.label;
  const days = Math.round((Date.parse(t.dueDate) - Date.parse(todayISO())) / 86400000);
  if (days < -1) return `Venció hace ${-days} días`;
  if (days < 2) return ['Venció ayer', 'Vence hoy', 'Vence mañana'][days + 1];
  return days < 7 ? `Vence el ${new Date(`${t.dueDate}T12:00`).toLocaleDateString('es-ES', { weekday: 'long' })}` : `Vence ${fmtDate(t.dueDate)}`;
}

export const taskHref = (t) => `#/p/${t.projectId}/tasks?task=${encodeURIComponent(t.id)}`;

/** Menú lateral del inicio. `active`: 'home', 'fotos' o el id de un filtro de tareas. */
export function fillHomeSide(data, active) {
  const side = document.querySelector('.home-side');
  if (!side) return;
  const link = (href, ico, label, id = '', extra = '') => `<a href="${href}" class="nav-item ${id && id === active ? 'active' : ''}" ${id && id === active ? 'aria-current="page"' : ''}>
      <span class="nav-icon">${icon(ico)}</span><span class="nav-text">${esc(label)}</span>${extra}</a>`;
  const button = (act, ico, label) => `<button type="button" class="nav-item" data-side="${act}"><span class="nav-icon">${icon(ico)}</span><span class="nav-text">${label}</span></button>`;
  side.innerHTML = `
    <nav class="nav nav-group" aria-label="Todos los proyectos">
      ${link('#/', 'home', 'Inicio', 'home')}
      ${taskGroups(data).map((g) => link(`#/tareas/${g.id}`, g.icon, g.label, g.id, `<span class="nav-count ${g.late && g.list.length ? 'late' : ''}">${g.list.length}</span>`)).join('')}
      ${link('#/fotos', 'camera', 'Fotos recientes', 'fotos')}
    </nav>
    <nav class="nav nav-group" aria-label="Proyectos">
      <span class="home-side-title">Proyectos</span>
      ${data.projects.slice(0, SIDE_PROJECTS).map((p) => link(`#/p/${p.id}/plans`, 'folder', p.name)).join('')}
      ${button('new', 'plus', 'Nuevo proyecto')}
    </nav>
    <nav class="nav sidebar-foot" aria-label="Aplicación">
      ${link('#/config/tutoriales', 'play', 'Tutoriales')}
      ${button('import', 'download', 'Importar o restaurar')}
      ${link('#/config', 'settings', 'Configuración')}
    </nav>`;
}

/** Cifras de todos los proyectos; las de tareas llevan a su lista. */
export function homeStats(data) {
  const g = Object.fromEntries(taskGroups(data).map((x) => [x.id, x.list.length]));
  const cell = (n, one, many, href, late) => `<${href ? `a href="${href}"` : 'div'} class="kpi ${late && n ? 'kpi-danger' : ''}"><span class="kpi-value">${n}</span><span class="kpi-label">${n === 1 ? one : many}</span></${href ? 'a' : 'div'}>`;
  return `<div class="kpis home-pc home-kpis">
    ${cell(g.abiertas, 'tarea abierta', 'tareas abiertas', '#/tareas/abiertas')}
    ${cell(g.vencidas, 'vencida', 'vencidas', '#/tareas/vencidas', true)}
    ${cell(g.verificar, 'por verificar', 'por verificar', '#/tareas/verificar')}
    ${cell(data.sheets.length, 'plano', 'planos')}
  </div>`;
}

/** «Para atender»: lo vencido y lo siguiente que vence en cualquier proyecto, y la última copia de seguridad. */
export function homeAttend(data) {
  const open = taskGroups(data).find((g) => g.id === 'abiertas').list;
  const names = new Map(data.projects.map((p) => [p.id, p.name]));
  const last = lastBackupAt();
  return `<aside class="card home-pc home-attend" aria-label="Para atender">
    <div class="home-sec-head"><h2>Para atender</h2>${open.length ? '<a class="link small" href="#/tareas/abiertas">Ver todas</a>' : ''}</div>
    ${open.slice(0, ATTEND).map((t) => `
      <a class="home-task" href="${taskHref(t)}">
        <span class="home-dot" style="background:${statusOf(t.status).color}"></span>
        <strong>${esc(t.title)}</strong>
        <small class="muted">${esc(names.get(t.projectId))}</small>
        <small class="${isOverdue(t) ? 'text-danger' : 'muted'}">${esc(dueText(t))}</small>
      </a>`).join('') || '<p class="muted small home-none">No hay tareas abiertas en tus proyectos.</p>'}
    ${session.mode === 'server' ? '' : `<a class="home-copy" href="#/config/copia"><strong>Copia de seguridad</strong><small class="muted">${last ? `Última: ${esc(fmtDateTime(last))}` : 'Aún no has hecho ninguna'}</small></a>`}
  </aside>`;
}
