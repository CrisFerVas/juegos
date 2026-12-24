// ⚙ › Enviar comentarios (nº 110): un formulario para contar un fallo o una idea. Sin servidor, el envío se hace con lo que
// tenga el teléfono: compartir (WhatsApp, Gmail…), correo o copiar. Se adjunta el informe técnico de Diagnóstico (sin planos,
// fotos ni textos de tareas).
import { toast } from '../core/ui.js';
import { appVersion } from './appsettings.js';
import { deviceInfo } from './diagnostics.js';

/** Dirección a la que llegan los comentarios por correo. Vacía = quien envía elige el destinatario. */
const FEEDBACK_EMAIL = '';

/** Informe técnico (versión, dispositivo y errores) que acompaña a los comentarios. */
async function techReport() {
  const info = await deviceInfo();
  return self.ObraErrors?.report(info) || Object.entries(info).map(([k, v]) => `${k}: ${v}`).join('\n');
}

/** Envía un texto con lo que haya disponible. `how` = 'share' | 'mail' | 'copy'. Devuelve true si salió. */
async function sendText(how, subject, text) {
  if (how === 'share' && navigator.share) {
    try {
      await navigator.share({ title: subject, text });
      return true;
    } catch (e) {
      if (e?.name === 'AbortError') return false; // lo canceló quien envía
      // Texto demasiado largo u otro fallo: se copia
      how = 'copy';
    }
  }
  if (how === 'mail') {
    // Los enlaces mailto muy largos se cortan en algunos teléfonos: el informe se recorta al final
    const body = text.length > 1800 ? `${text.slice(0, 1800)}\n…(informe recortado; usa «Copiar» para enviarlo entero)` : text;
    location.href = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    return true;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('Copiado: pégalo en tu mensaje (WhatsApp, correo…)', 'ok');
    return true;
  } catch {
    toast('No se pudo copiar el texto', 'error');
    return false;
  }
}

const sendButtons = (prefix) => `
  <div class="fb-send">
    ${navigator.share ? `<button type="button" class="btn btn-primary btn-sm" data-${prefix}="share">Compartir…</button>` : ''}
    <button type="button" class="btn ${navigator.share ? '' : 'btn-primary'} btn-sm" data-${prefix}="mail">Correo</button>
    <button type="button" class="btn btn-sm" data-${prefix}="copy">Copiar</button>
  </div>`;

const KINDS = [
  { id: 'bug', label: 'Algo falla' },
  { id: 'idea', label: 'Una idea' },
  { id: 'like', label: 'Me gusta' },
];

export function renderFeedback(box) {
  let kind = 'bug';
  box.innerHTML = `
    <p class="muted small">Cuéntanos qué falla, qué mejorarías o qué te gusta. Se envía por la app que elijas (WhatsApp, correo…).</p>
    <div class="seg-choice fb-kind" role="group" aria-label="Tipo de comentario">
      ${KINDS.map((k) => `<button type="button" data-kind="${k.id}" class="${k.id === kind ? 'on' : ''}">${k.label}</button>`).join('')}
    </div>
    <label class="field-label" for="fb-text">Tu comentario</label>
    <textarea id="fb-text" rows="5" placeholder="Por ejemplo: al abrir un plano grande se queda en blanco unos segundos…"></textarea>
    <label class="check"><input type="checkbox" id="fb-tech" checked /> Incluir el informe técnico (versión, dispositivo y errores; no incluye tus planos, fotos ni tareas)</label>
    ${sendButtons('fb-send')}`;
  box.querySelectorAll('[data-kind]').forEach((b) =>
    b.addEventListener('click', () => {
      kind = b.dataset.kind;
      box.querySelectorAll('[data-kind]').forEach((x) => x.classList.toggle('on', x === b));
    })
  );
  box.querySelectorAll('[data-fb-send]').forEach((b) =>
    b.addEventListener('click', async () => {
      const ta = box.querySelector('#fb-text');
      const msg = ta.value.trim();
      if (!msg) {
        ta.focus();
        ta.classList.add('invalid');
        return toast('Escribe tu comentario', 'warn');
      }
      ta.classList.remove('invalid');
      const label = KINDS.find((k) => k.id === kind).label;
      const parts = [`PlanMark · ${label}`, '', msg];
      if (box.querySelector('#fb-tech').checked) parts.push('', '— Informe técnico —', await techReport());
      if (await sendText(b.dataset.fbSend, `PlanMark ${await appVersion()}: ${label}`, parts.join('\n'))) {
        ta.value = '';
        toast('¡Gracias por tu comentario!', 'ok');
      }
    })
  );
}
