// ⚙ › Novedades y ⚙ › Enviar comentarios (nº 110): lo que trae cada versión con «Funciona / No funciona» y un formulario
// para contar un fallo o una idea. Sin servidor, el envío se hace con lo que tenga el teléfono: compartir (WhatsApp,
// Gmail…), correo o copiar. Se adjunta el informe técnico de Diagnóstico (sin planos, fotos ni textos de tareas).
import { esc, toast } from '../ui.js';
import { CHANGES, CURRENT_VERSION, readMarks, setMark } from '../changelog.js';
import { deviceInfo } from './diagnostics.js';

/** Dirección a la que llegan los comentarios por correo. Vacía = quien envía elige el destinatario. */
export const FEEDBACK_EMAIL = '';

const fmtDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });

/** Informe técnico (versión, dispositivo y errores) que acompaña a los comentarios. */
async function techReport() {
  const info = await deviceInfo();
  return self.ObraErrors?.report(info) || Object.entries(info).map(([k, v]) => `${k}: ${v}`).join('\n');
}

/** Envía un texto con lo que haya disponible. `how` = 'share' | 'mail' | 'copy'. Devuelve true si salió. */
export async function sendText(how, subject, text) {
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

// ---------- Novedades ----------
export function renderNews(box) {
  const marks = readMarks();
  box.innerHTML = `
    <p class="muted small">Lo nuevo de cada versión. Si lo pruebas, marca si <strong>funciona</strong> o <strong>no funciona</strong> y
      envía tus respuestas: así sabemos qué arreglar primero.</p>
    ${CHANGES.map((c) => `
      <div class="news-version">
        <h4>Versión ${c.v}${c.v === CURRENT_VERSION ? ' <span class="pill">actual</span>' : ''} <small class="muted">${esc(fmtDay(c.date))}</small></h4>
        <ul class="news-list">${c.items.map((it) => `
          <li data-item="${esc(it.id)}">
            <span class="news-text">${esc(it.text)}</span>
            <span class="news-marks" role="group" aria-label="¿Funciona?">
              <button type="button" class="news-mark ok ${marks[it.id] === 'ok' ? 'on' : ''}" data-mark="ok" aria-pressed="${marks[it.id] === 'ok'}">✓ Funciona</button>
              <button type="button" class="news-mark ko ${marks[it.id] === 'ko' ? 'on' : ''}" data-mark="ko" aria-pressed="${marks[it.id] === 'ko'}">✗ No funciona</button>
            </span>
          </li>`).join('')}</ul>
      </div>`).join('')}
    <label class="field-label" for="news-note">Comentario (opcional)</label>
    <textarea id="news-note" rows="3" placeholder="Qué no funcionó, en qué pantalla, qué esperabas…"></textarea>
    <p class="muted small" id="news-count"></p>
    ${sendButtons('news-send')}`;

  const count = () => {
    const m = readMarks();
    const ids = CHANGES.flatMap((c) => c.items.map((i) => i.id));
    const ok = ids.filter((i) => m[i] === 'ok').length;
    const ko = ids.filter((i) => m[i] === 'ko').length;
    box.querySelector('#news-count').textContent = ok + ko ? `Has marcado ${ok} que funcionan y ${ko} que no.` : 'Aún no has marcado nada.';
  };
  count();
  box.querySelectorAll('[data-mark]').forEach((b) =>
    b.addEventListener('click', () => {
      const li = b.closest('[data-item]');
      const on = !b.classList.contains('on');
      li.querySelectorAll('[data-mark]').forEach((x) => {
        const active = on && x === b;
        x.classList.toggle('on', active);
        x.setAttribute('aria-pressed', String(active));
      });
      setMark(li.dataset.item, on ? b.dataset.mark : null);
      count();
    })
  );
  box.querySelectorAll('[data-news-send]').forEach((b) =>
    b.addEventListener('click', async () => {
      const m = readMarks();
      const lines = [];
      for (const c of CHANGES) {
        const marked = c.items.filter((i) => m[i.id]);
        if (!marked.length) continue;
        lines.push(`Versión ${c.v}:`);
        for (const i of marked) lines.push(`  ${m[i.id] === 'ok' ? '✓ Funciona' : '✗ NO funciona'} · ${i.text}`);
      }
      const note = box.querySelector('#news-note').value.trim();
      if (!lines.length && !note) return toast('Marca al menos una novedad o escribe un comentario', 'warn');
      const text = ['Novedades de PlanMark: mis pruebas', '', ...lines, ...(note ? ['', `Comentario: ${note}`] : []), '', '— Informe técnico —', await techReport()].join('\n');
      await sendText(b.dataset.newsSend, `PlanMark v${CURRENT_VERSION}: pruebas de las novedades`, text);
    })
  );
}

// ---------- Enviar comentarios ----------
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
      if (await sendText(b.dataset.fbSend, `PlanMark v${CURRENT_VERSION}: ${label}`, parts.join('\n'))) {
        ta.value = '';
        toast('¡Gracias por tu comentario!', 'ok');
      }
    })
  );
}
