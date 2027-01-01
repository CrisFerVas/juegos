// Chat de Especificaciones (nº 289): cada pregunta se contesta con los párrafos de los documentos que la responden, palabra por palabra, y el
// sitio donde están. Las preguntas se recuerdan en este dispositivo.

import { db } from '../core/db.js';
import { esc, logError } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { specKind, specText, readingNow } from '../project/spectext.js';
import { buildIndex, ask, excerpt } from '../project/specsearch.js';
import { openSpec } from './specreader.js';

const KEEP = 20; // preguntas que se recuerdan
const SHOWN = 3; // citas a la vista; las demás, con «Ver más»
const keyOf = (ctx) => `specchat:${ctx.project.id}`;
let cache = { stamp: null, index: null }; // el índice se rehace solo si cambian los documentos

async function indexOf(specs) {
  const docs = (await Promise.all(specs.map(async (spec) => ({ spec, data: await specText(spec) })))).filter((d) => d.data?.passages.length);
  const stamp = docs.map((d) => `${d.spec.id}:${d.data.at}:${d.data.passages.length}:${d.spec.name}:${d.spec.folder}`).join('|');
  if (cache.stamp !== stamp) cache = { stamp, index: buildIndex(docs.map((d) => ({ spec: d.spec, passages: d.data.passages }))) };
  return cache.index;
}

const marked = (parts) => parts.map((p) => {
  const t = p.on ? `<mark>${esc(p.t)}</mark>` : esc(p.t);
  return p.key ? `<b>${t}</b>` : t; // la frase que responde
}).join('');
const placeOf = (h) => [h.x.p && specKind(h.spec.name) === 'pdf' ? `pág. ${h.x.p}` : '', h.x.h].filter(Boolean).join(' · ');

function answerHTML(res, waiting) {
  if (res.empty) return '<p>Escribe qué quieres saber, por ejemplo el nombre de un material, un equipo o una prueba.</p>';
  const missing = res.missing.length && res.hits.length ? `<p class="muted small">${res.missing.map((w) => `«${esc(w)}»`).join(', ')} no aparece en los documentos.</p>` : '';
  const later = waiting ? ' Aún quedan documentos por leer.' : '';
  if (!res.hits.length) return `<p>No lo encontré en los documentos.${later} Prueba con otras palabras, como estarían escritas en ellos.</p>`;
  return `<p>${res.sure ? 'Esto dicen los documentos:' : `No estoy seguro de que esto lo responda.${later} Es lo más parecido:`}</p>${missing}
    ${res.hits.map((h, i) => `<button type="button" class="spec-hit" data-hit="${i}" ${i < SHOWN ? '' : 'hidden'}>
      <span class="spec-src">${icon('file', 16)}<span><strong>${esc(h.spec.name.replace(/\.[^.]+$/, ''))}</strong>${placeOf(h) ? ` · ${esc(placeOf(h))}` : ''}</span></span>
      <span class="spec-quote">${marked(excerpt(h.x.t, h.marks, i ? 260 : 460))}</span></button>`).join('')}
    ${res.hits.length > SHOWN ? `<button type="button" class="btn btn-sm" data-moreh>Ver ${res.hits.length - SHOWN} más</button>` : ''}`;
}

/** Monta el chat en `box`. `refresh()`: han cambiado los documentos leídos. */
export function mountSpecChat(box, ctx) {
  const specs = ctx.specs.filter((s) => specKind(s.name));
  box.innerHTML = `
    <div class="spec-log" role="log" aria-live="polite"></div>
    <p class="spec-state muted small" role="status" hidden></p>
    <form class="spec-form"><input type="text" name="q" maxlength="300" autocomplete="off" enterkeyhint="search" placeholder="Pregunta a los documentos…" aria-label="Pregunta a los documentos" />
      <button type="submit" class="btn btn-primary" aria-label="Preguntar">${icon('send')}</button></form>`;
  const log = box.querySelector('.spec-log');
  const form = box.querySelector('form');
  const answers = []; // lo encontrado en cada respuesta, para abrirlo
  let questions = [];
  const waiting = async () => {
    for (const s of specs) {
      const d = await specText(s);
      if (!d || (d.pending.length && !d.stopped)) return true;
    }
    return false;
  };

  const intro = async () => {
    // Apartados reales de sus documentos como ejemplo: siempre se encuentran
    const heads = [...new Set((await Promise.all(specs.map(specText))).flatMap((d) => (d?.passages || []).map((x) => x.h)).filter((h) => h && h.length < 60 && !/^Hoja «/.test(h)).map((h) => h.replace(/^[\d.)\s]+/, '').trim()).filter((h) => h.length > 6))];
    const some = heads.length ? [0.25, 0.5, 0.75].map((k) => heads[Math.floor(heads.length * k)]) : [];
    if (questions.length || !log.isConnected) return;
    log.innerHTML = `<div class="spec-intro">${icon('search', 32)}<p><strong>Pregunta a los documentos</strong></p>
      <p class="muted small">Te muestra el párrafo original que responde y su página. No redacta ni inventa nada, y funciona sin conexión.</p>
      ${some.length ? `<div class="spec-tips">${[...new Set(some)].map((h) => `<button type="button" class="chip" data-q="${esc(h)}">${esc(h)}</button>`).join('')}</div>` : ''}
      </div>`;
  };
  const put = async (q, previous) => {
    log.insertAdjacentHTML('beforeend', `<div class="spec-q">${esc(q)}</div><p class="muted small">Buscando…</p>`);
    const wait = log.lastElementChild;
    const res = ask(await indexOf(specs), q, previous);
    const html = answerHTML(res, await waiting());
    answers.push(Object.assign(res, { q, previous, stamp: cache.stamp }));
    wait.outerHTML = `<div class="spec-a" data-a="${answers.length - 1}">${html}</div>`;
  };
  /** Se ha leído algo más: las respuestas que ya estaban se contestan otra vez, sin moverse de su sitio. */
  const again = async () => {
    const index = await indexOf(specs);
    const later = await waiting();
    for (const [i, a] of answers.entries()) {
      const el = a.stamp !== cache.stamp && log.querySelector(`[data-a="${i}"]`);
      if (!el) continue;
      answers[i] = Object.assign(ask(index, a.q, a.previous), { q: a.q, previous: a.previous, stamp: cache.stamp });
      const html = answerHTML(answers[i], later);
      if (el.innerHTML !== html) el.innerHTML = html;
    }
  };
  const toLast = () => {
    const el = [...log.querySelectorAll('.spec-q')].at(-1);
    if (el) log.scrollTop = el.offsetTop - log.offsetTop - 8;
  };
  const clearBtn = () => {
    log.querySelector('.spec-clear')?.remove();
    if (questions.length) log.insertAdjacentHTML('afterbegin', '<button type="button" class="link small spec-clear">Borrar las preguntas</button>');
  };
  const send = async (q) => {
    if (!questions.length) log.innerHTML = '';
    const previous = questions.at(-1) || '';
    questions = [...questions, q].slice(-KEEP);
    await put(q, previous);
    clearBtn();
    toLast();
    await db.metaSet(keyOf(ctx), questions);
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = form.q.value.trim();
    if (!q) return;
    form.q.value = '';
    if (matchMedia('(pointer: coarse)').matches) form.q.blur(); // sin el teclado se ve la respuesta
    send(q).catch(logError('Especificaciones: preguntar'));
  });
  log.addEventListener('click', (e) => {
    const tip = e.target.closest('[data-q]');
    const hit = e.target.closest('[data-hit]');
    const more = e.target.closest('[data-moreh]');
    if (tip) send(tip.dataset.q).catch(logError('Especificaciones: preguntar'));
    else if (hit) {
      const h = answers[Number(hit.closest('[data-a]').dataset.a)].hits[Number(hit.dataset.hit)];
      openSpec(h.spec, h).catch(logError('Especificaciones: abrir cita'));
    } else if (more) {
      more.parentElement.querySelectorAll('[hidden]').forEach((x) => (x.hidden = false));
      more.remove();
    } else if (e.target.closest('.spec-clear')) {
      questions = [];
      db.metaDel(keyOf(ctx)).catch(() => {});
      intro().catch(logError('Especificaciones: chat'));
    }
  });

  const start = async () => {
    questions = (await db.metaGet(keyOf(ctx)).catch(() => null)) || [];
    if (!questions.length) return intro();
    for (const [i, q] of questions.entries()) await put(q, questions[i - 1] || '');
    clearBtn();
    toLast();
  };
  const ready = start().catch(logError('Especificaciones: chat'));
  const stateEl = box.querySelector('.spec-state');
  return {
    async refresh() {
      await ready;
      const on = await waiting();
      const busy = readingNow();
      stateEl.hidden = !on || !busy;
      if (!stateEl.hidden) stateEl.textContent = busy.page ? 'Leyendo páginas escaneadas. Ya puedes preguntar por lo demás.' : 'Leyendo los documentos…';
      if (!questions.length) await intro();
      else if (!readingNow() || busy?.page) await again();
    },
  };
}
