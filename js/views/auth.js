import { login, register, recover, inviteInfo, acceptInvite, verifyEmail, resendVerify, sendRecoverCode, session, logout } from '../core/sync.js';
import { esc } from '../core/ui.js';

const ROLE_NAMES = { admin: 'administrador', miembro: 'miembro', seguidor: 'seguidor (solo lectura)' };

/** Campo de contraseña con botón para mostrarla u ocultarla. */
export function passwordField({ name = 'password', label = 'Contraseña', autocomplete = 'current-password', help = '', id = '' }) {
  return `
    <label class="field"><span>${esc(label)}</span>
      <span class="pw-wrap">
        <input ${id ? `id="${id}"` : ''} name="${name}" type="password" autocomplete="${autocomplete}" ${autocomplete === 'new-password' ? 'minlength="8"' : ''} required />
        <button type="button" class="pw-toggle" data-pw-toggle aria-label="Mostrar contraseña" title="Mostrar contraseña">👁</button>
      </span>
      ${help ? `<small class="muted">${esc(help)}</small>` : ''}
    </label>`;
}
export function bindPasswordToggles(root) {
  root.querySelectorAll('[data-pw-toggle]').forEach((b) => {
    b.onclick = () => {
      const input = b.previousElementSibling;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      b.classList.toggle('on', show);
      b.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
      b.title = b.getAttribute('aria-label');
    };
  });
}

/**
 * Pantalla de acceso: iniciar sesión, crear cuenta y recuperar la contraseña.
 * Con `invite` (token de una invitación personal) muestra el proyecto y el rol, fija el email y da acceso al entrar.
 * Con `verify`, la sesión ya está iniciada y solo falta confirmar el email con el código (nº 251).
 * `onDone(projectId?)` se llama con la sesión ya iniciada.
 */
export function renderAuth(root, { onDone, message = '', invite = null, verify = false }) {
  let mode = verify ? 'verify' : invite ? 'register' : 'login';
  let info = null; // datos de la invitación
  let inviteError = '';
  let pending = null; // lo ya escrito mientras se pide el segundo paso (nº 267)
  const kept = {}; // valores escritos que se conservan al cambiar de modo o tras un error

  const subtitle = {
    login: 'Inicia sesión para acceder a los proyectos de tu equipo.',
    register: 'Crea tu cuenta. Si te han invitado por email, usa ese mismo email.',
    verify: '',
    second: 'Abre tu aplicación de códigos (Google Authenticator, Microsoft Authenticator…) y escribe el de PlanMark.',
    recover: 'Escribe tu email, uno de tus códigos de recuperación (o el código que te dé el administrador del servidor) y la contraseña nueva.',
  };

  const draw = (error = '') => {
    const inviteBox = invite
      ? info
        ? `<p class="auth-invite">${info.invitedBy ? `${esc(info.invitedBy)} te invita` : 'Te han invitado'} a <strong>${esc(info.projectName)}</strong> como <strong>${esc(ROLE_NAMES[info.role] || info.role)}</strong>.
            ${mode === 'login' ? 'Inicia sesión para unirte.' : mode === 'register' ? 'Crea tu cuenta para unirte.' : ''}</p>`
        : inviteError
          ? `<p class="auth-error">${esc(inviteError)}</p>`
          : '<p class="auth-note">Comprobando la invitación...</p>'
      : '';
    // La invitación es para un email concreto: no se puede cambiar
    const emailField = `<label class="field"><span>Email</span><input name="email" type="email" autocomplete="username" inputmode="email" required
      ${info ? `value="${esc(info.email)}" readonly` : ''} /></label>`;
    const fields = {
      verify: `
        <p>Te enviamos un código de 6 cifras a <strong>${esc(session.user?.email || '')}</strong>. Si no lo ves, mira en la carpeta de spam.</p>
        <label class="field"><span>Código</span><input name="code" class="auth-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" required /></label>`,
      second: `
        <label class="field"><span>Código de verificación</span><input name="code" class="auth-code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="11" placeholder="000000" required /></label>
        <p class="muted small">¿No tienes el teléfono? Escribe aquí uno de tus códigos de recuperación.</p>`,
      login: `
        ${emailField}
        ${passwordField({ autocomplete: 'current-password' })}
        <p class="auth-forgot"><button class="link small" type="button" data-mode="recover">¿Olvidaste tu contraseña?</button></p>`,
      register: `
        <label class="field"><span>Nombre y apellidos</span><input name="name" autocomplete="name" required /></label>
        ${emailField}
        ${passwordField({ autocomplete: 'new-password', help: 'Mínimo 8 caracteres.' })}`,
      recover: `
        ${emailField}
        <p class="auth-forgot"><button class="link small" type="button" id="send-code">Enviarme un código por correo</button></p>
        <label class="field"><span>Código</span><input name="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="ABCD-EFGH" required /></label>
        ${passwordField({ label: 'Contraseña nueva', autocomplete: 'new-password', help: 'Mínimo 8 caracteres. Se cerrará la sesión en tus otros dispositivos.' })}
        <details class="auth-help"><summary>No tengo ningún código</summary>
          <p class="small">Los códigos de recuperación se crean en <strong>Mi cuenta</strong> con la sesión iniciada. Si no los guardaste,
          pide a quien gestiona el servidor de tu empresa un código de restablecimiento
          (<code>npm run admin -- reset-password tu@email</code>). Es válido 24 horas y un solo uso.</p>
        </details>`,
    }[mode];
    const submit = { verify: 'Confirmar correo', second: 'Entrar', login: 'Iniciar sesión', register: inviteBox && info ? 'Crear cuenta y unirme' : 'Crear cuenta', recover: 'Cambiar contraseña y entrar' }[mode];
    const switcher = {
      verify: '<button class="link" type="button" id="resend">Enviar otro código</button> · <button class="link" type="button" id="other-account">Usar otro correo</button>',
      second: '<button class="link" type="button" data-mode="login">‹ Volver a iniciar sesión</button>',
      login: '¿No tienes cuenta? <button class="link" type="button" data-mode="register">Crear una cuenta</button>',
      register: '¿Ya tienes cuenta? <button class="link" type="button" data-mode="login">Iniciar sesión</button>',
      recover: '<button class="link" type="button" data-mode="login">‹ Volver a iniciar sesión</button>',
    }[mode];

    root.innerHTML = `
      <div class="auth">
        <div class="auth-card card">
          <div class="brand auth-brand"><img src="icons/icon-64.png" alt="" /> PlanMark</div>
          ${mode === 'recover' ? '<h2 class="auth-title">Recuperar la contraseña</h2>' : ''}
          ${mode === 'verify' ? '<h2 class="auth-title">Confirma tu correo</h2>' : ''}
          ${mode === 'second' ? '<h2 class="auth-title">Segundo paso</h2>' : ''}
          ${subtitle[mode] && !(info && !['recover', 'second'].includes(mode)) ? `<p class="muted">${esc(subtitle[mode])}</p>` : ''}
          ${inviteBox}
          ${message && !error ? `<p class="auth-note">${esc(message)}</p>` : ''}
          ${error ? `<p class="auth-error" role="alert">${esc(error)}</p>` : ''}
          <form id="auth-form" novalidate>
            ${fields}
            <button class="btn btn-primary btn-block" type="submit">${submit}</button>
          </form>
          <p class="center small auth-switch">${switcher}</p>
        </div>
      </div>`;

    const form = root.querySelector('#auth-form');
    for (const [k, v] of Object.entries(kept)) if (form.elements[k] && k !== 'password' && k !== 'code' && !form.elements[k].readOnly) form.elements[k].value = v;
    bindPasswordToggles(root);
    root.querySelectorAll('[data-mode]').forEach((b) => {
      b.onclick = () => {
        Object.assign(kept, Object.fromEntries(new FormData(form)));
        mode = b.dataset.mode;
        message = '';
        pending = null;
        draw();
      };
    });
    /** Botones que piden un código por correo: enseñan el resultado sin perder lo escrito. */
    const sendCode = (id, send, ok) => root.querySelector(id)?.addEventListener('click', async (e) => {
      Object.assign(kept, Object.fromEntries(new FormData(form)));
      e.currentTarget.disabled = true;
      try {
        await send();
        message = ok;
        draw();
      } catch (err) {
        draw(err.status ? err.message : 'No se pudo conectar con el servidor. Revisa tu conexión.');
      }
    });
    sendCode('#resend', resendVerify, 'Te hemos enviado otro código. El anterior ya no vale.');
    sendCode('#send-code', () => sendRecoverCode(form.elements.email.value.trim()), 'Si hay una cuenta con ese correo, le hemos enviado un código. Mira también en spam.');
    root.querySelector('#other-account')?.addEventListener('click', () => logout(invite ? `#/invite/${invite}` : '#/'));
    const firstEmpty = [...form.querySelectorAll('input')].find((i) => !i.value) || form.querySelector('input');
    firstEmpty.focus();

    form.onsubmit = async (e) => {
      e.preventDefault();
      const missing = [...form.querySelectorAll('[required]')].find((i) => !i.value.trim());
      if (missing) {
        missing.focus();
        missing.classList.add('invalid');
        return;
      }
      const v = Object.fromEntries(new FormData(form));
      Object.assign(kept, v);
      if (mode !== 'second') pending = { mode, ...v };
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      btn.textContent = 'Un momento...';
      try {
        const okInvite = invite && info ? invite : null;
        let projectId = null;
        let joined = false;
        if (mode === 'verify') await verifyEmail(v.code);
        else if (pending.mode === 'login') await login(pending.email, pending.password, mode === 'second' ? v.code : undefined);
        else if (mode === 'register') {
          await register(v.name, v.email, v.password, okInvite);
          joined = session.user.verified !== false; // sin correo que confirmar, el servidor ya dio el acceso
          if (joined && okInvite) projectId = Object.keys(session.roles)[0] || null;
        } else {
          const r = await recover(pending.email, pending.code, pending.password, mode === 'second' ? v.code : undefined);
          sessionStorage.setItem('obraplan.recovered', String(r.recoveryCodesLeft ?? ''));
        }
        if (session.user.verified === false) {
          mode = 'verify';
          message = '';
          return draw();
        }
        if (okInvite && !joined) projectId = (await acceptInvite(okInvite)).project.id;
        onDone(projectId);
        pending = null;
      } catch (err) {
        if (err.need === 'code' && mode !== 'second') {
          mode = 'second';
          message = '';
          return draw();
        }
        draw(err.status ? err.message : 'No se pudo conectar con el servidor. Revisa tu conexión.');
      }
    };
  };

  draw();
  if (invite) {
    inviteInfo(invite)
      .then((r) => {
        info = r;
        if (mode === 'register' && r.account) mode = 'login';
      })
      .catch((err) => (inviteError = err.status ? err.message : 'No se pudo comprobar la invitación (sin conexión).'))
      .finally(() => {
        const form = root.querySelector('#auth-form');
        if (form) Object.assign(kept, Object.fromEntries(new FormData(form)));
        if (inviteError && mode === 'register') mode = 'login';
        draw();
      });
  }
}
