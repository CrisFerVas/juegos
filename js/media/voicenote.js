// Notas de voz en los comentarios de las tareas (nº 212): para dejar constancia en obra sin escribir (con guantes, en
// altura). Se graba con el micrófono (MediaRecorder, Opus a 32 kbit/s ≈ 240 KB por minuto) y se guarda como un archivo
// más del proyecto (se sincroniza y va en las copias). El comentario queda { id, by, at, text: '', audioId, dur }.
import { fileUrl } from '../core/db.js';
import { esc, toast, listenWhile, logError } from '../core/ui.js';
import { icon } from '../core/icons.js';

const MAX_SECONDS = 5 * 60;
const TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];

export const voiceSupported = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
export const fmtDur = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.round(s || 0) % 60).padStart(2, '0')}`;

/**
 * Barra de grabación en lugar de `form` (el campo de comentario): punto rojo, tiempo, ✕ descartar y «Enviar».
 * Llama a `onDone(blob, segundos)` al enviar. Se detiene sola a los 5 minutos (y se envía).
 */
export async function recordVoice(form, onDone) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    const denied = e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
    toast(denied ? 'Permite el micrófono para grabar notas de voz (icono del candado junto a la dirección)' : 'No se encontró un micrófono', 'error', { important: true });
    return;
  }
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
  const rec = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const bar = document.createElement('div');
  bar.className = 'voice-rec';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Grabando nota de voz');
  bar.innerHTML = `
    <button type="button" class="icon-btn voice-cancel" aria-label="Descartar la grabación" title="Descartar">${icon('trash', 20)}</button>
    <span class="voice-dot" aria-hidden="true"></span><span class="voice-time" aria-live="off">0:00</span>
    <span class="voice-hint muted small">Grabando…</span>
    <button type="button" class="btn btn-primary voice-send">${icon('check', 18)} Enviar</button>`;
  form.hidden = true;
  form.after(bar);
  const t0 = performance.now();
  const seconds = () => (performance.now() - t0) / 1000;
  const tick = setInterval(() => {
    bar.querySelector('.voice-time').textContent = fmtDur(seconds());
    if (seconds() >= MAX_SECONDS) finish(true);
  }, 250);
  let ended = false;
  const finish = (send) => {
    if (ended) return;
    ended = true;
    clearInterval(tick);
    const dur = seconds();
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      gone.disconnect();
      bar.remove();
      form.hidden = false;
      if (!send) return;
      const blob = new Blob(chunks, { type: (rec.mimeType || mimeType || 'audio/webm').split(';')[0] });
      if (dur < 0.6 || !blob.size) return toast('La nota de voz es demasiado corta', 'warn');
      Promise.resolve(onDone(blob, Math.round(dur * 10) / 10)).catch(logError('Nota de voz: guardar'));
    };
    if (rec.state !== 'inactive') rec.stop();
    else rec.onstop();
  };
  bar.querySelector('.voice-send').addEventListener('click', () => finish(true));
  bar.querySelector('.voice-cancel').addEventListener('click', () => finish(false));
  // Si se apaga la pantalla, se cambia de app o se cierra la ficha a mitad: se guarda lo grabado (solo ✕ lo descarta)
  listenWhile(bar, document, 'visibilitychange', () => document.hidden && finish(true));
  const gone = new MutationObserver(() => {
    if (!bar.isConnected) {
      gone.disconnect();
      finish(true);
    }
  });
  gone.observe(document.body, { childList: true, subtree: true });
  rec.start(1000);
}

/** Reproductor de una nota de voz guardada en un comentario. */
export const voiceNoteHTML = (c) => `
  <div class="voice-note" data-audio="${esc(c.audioId)}" data-dur="${Number(c.dur) || 0}">
    <button type="button" class="voice-play" aria-label="Reproducir la nota de voz">${icon('play', 18)}</button>
    <span class="voice-track" aria-hidden="true"><span></span></span>
    <span class="voice-len">${fmtDur(c.dur)}</span>
  </div>`;

let playing = null; // { audio, el }: solo suena una nota a la vez

/** Activa los reproductores de `root`. */
export function bindVoiceNotes(root) {
  root.querySelectorAll('.voice-note').forEach((el) => {
    const btn = el.querySelector('.voice-play');
    const fill = el.querySelector('.voice-track span');
    const len = el.querySelector('.voice-len');
    const dur = Number(el.dataset.dur) || 0;
    const show = (on) => {
      btn.innerHTML = icon(on ? 'pause' : 'play', 18);
      btn.setAttribute('aria-label', on ? 'Pausar la nota de voz' : 'Reproducir la nota de voz');
      el.classList.toggle('playing', on);
    };
    btn.addEventListener('click', async () => {
      if (playing?.el === el) {
        if (playing.audio.paused) playing.audio.play();
        else playing.audio.pause();
        return;
      }
      if (playing) playing.audio.pause();
      const url = await fileUrl(el.dataset.audio).catch(() => '');
      if (!url) return toast('La nota de voz aún no está en este dispositivo', 'warn');
      const audio = new Audio(url);
      playing = { audio, el };
      // Los audios de MediaRecorder no traen la duración: se usa la guardada al grabar
      const total = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : dur) || 1;
      audio.ontimeupdate = () => {
        fill.style.width = `${Math.min(100, (audio.currentTime / total()) * 100)}%`;
        len.textContent = fmtDur(audio.currentTime);
      };
      audio.onplay = () => show(true);
      audio.onpause = () => show(false);
      audio.onended = () => {
        show(false);
        fill.style.width = '0%';
        len.textContent = fmtDur(dur);
        if (playing?.audio === audio) playing = null;
      };
      audio.play().catch(() => toast('No se pudo reproducir la nota de voz', 'error'));
      // Al cerrar la ficha se detiene
      const stopIfGone = new MutationObserver(() => {
        if (!el.isConnected) {
          stopIfGone.disconnect();
          audio.pause();
          if (playing?.audio === audio) playing = null;
        }
      });
      stopIfGone.observe(document.body, { childList: true, subtree: true });
    });
  });
}
