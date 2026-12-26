// Compartir un proyecto sin servidor (nº 128): se envía una COPIA (.zip con planos, tareas, fotos…, dentro de un PDF para que
// Chrome deje compartirla, nº 223) por WhatsApp, correo, etc.,
// y un enlace / código QR que abre PlanMark en «Recibir un proyecto» (#/recibir) para cargarla. No es colaboración en vivo:
// cada persona trabaja en su copia (para eso hace falta el servidor de equipo).
import { esc, modal, toast, userName, fmtSize } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { buildBackupZip } from './devicebackup.js';
import { wrapBackupPdf, shareFile, SHARE_MAX } from './backuppdf.js';
import { logError } from '../core/errors.js';

const ascii = (s) => String(s || 'proyecto').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'proyecto';

/** Dirección de «Recibir un proyecto» en esta misma instalación de PlanMark (GitHub Pages, servidor…). */
function receiveUrl(project) {
  const base = `${location.origin}${location.pathname}`;
  const q = new URLSearchParams({ p: project.name.slice(0, 60) });
  const me = userName();
  if (me && me !== 'Yo') q.set('de', me.slice(0, 40));
  return `${base}#/recibir?${q}`;
}

/** Código QR (SVG) de un texto. La librería va en vendor/ (funciona sin conexión). */
export async function qrSvg(text, alt = 'Código QR para abrir PlanMark') {
  const { default: qrcode } = await import(new URL('../../vendor/qrcode/qrcode.mjs', import.meta.url).href);
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true, alt });
}

/** Ventana «Compartir proyecto»: enviar la copia y enlace + QR para que la otra persona la abra. */
export async function shareProjectDialog(project) {
  const url = receiveUrl(project);
  const canShare = typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [new File(['%PDF'], 'p.pdf', { type: 'application/pdf' })] });
  let zipFile = null;
  const { el } = modal({
    title: 'Compartir proyecto',
    sheet: true,
    body: `
      <div class="share-proj">
        <p class="share-name"><strong>${esc(project.name)}</strong></p>
        <div class="share-note">${icon('info', 18)}<span>Se envía una <strong>copia</strong> del proyecto (planos, tareas, fotos, partes y modelos).
          La otra persona la abre en su PlanMark y trabaja en su copia: los cambios de cada uno no se juntan.</span></div>
        <section class="share-step">
          <h4><span class="share-num">1</span> Envía la copia</h4>
          <button type="button" class="btn btn-primary btn-block" data-sh="send">${icon(canShare ? 'upload' : 'download', 18)}
            ${canShare ? 'Enviar copia por WhatsApp, correo…' : 'Descargar la copia (.zip)'}</button>
          <p class="muted small share-status" aria-live="polite"></p>
        </section>
        <section class="share-step">
          <h4><span class="share-num">2</span> Que la abra con este enlace o QR</h4>
          <p class="muted small">Abre PlanMark en «Recibir un proyecto»: ahí elige el archivo que le enviaste. Si tiene PlanMark instalada,
            también puede tocar el archivo en WhatsApp › Compartir › PlanMark.</p>
          <div class="share-qr-wrap"><div class="share-qr" aria-label="Código QR">${icon('grid', 32)}</div></div>
          <div class="share-link"><input readonly value="${esc(url)}" aria-label="Enlace" /></div>
          <div class="row-gap share-link-btns">
            <button type="button" class="btn" data-sh="copy">${icon('list', 18)} Copiar enlace</button>
            ${canShare ? `<button type="button" class="btn" data-sh="link">${icon('upload', 18)} Enviar enlace</button>` : ''}
          </div>
        </section>
      </div>`,
  });
  qrSvg(url).then((svg) => (el.querySelector('.share-qr').innerHTML = svg)).catch(logError('QR del proyecto'));
  const status = el.querySelector('.share-status');

  let pdfFile = null;
  el.querySelector('[data-sh=send]').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      if (!zipFile) {
        status.textContent = 'Preparando la copia...';
        const zip = await buildBackupZip((msg) => (status.textContent = msg), { projectId: project.id });
        zipFile = new File([zip], `PlanMark-${ascii(project.code || project.name)}.zip`, { type: 'application/zip' });
        // Chrome no comparte .zip: para WhatsApp, correo… la copia va adjunta dentro de un PDF (nº 223)
        pdfFile = new File([wrapBackupPdf(zip, {
          title: `Proyecto «${project.name}» de PlanMark`,
          zipName: zipFile.name,
          lines: [
            `${userName() && userName() !== 'Yo' ? `${userName()} te comparte` : 'Te comparten'} una copia de este proyecto: planos, tareas, fotos, partes y modelos.`,
            `Para abrirla: entra en PlanMark (${url}) y elige este mismo archivo PDF en «Recibir un proyecto».`,
            'Si tienes PlanMark instalada, también puedes compartir este archivo directamente a PlanMark.',
            'No cambies este archivo: la copia va adjunta dentro del PDF.',
          ],
        })], zipFile.name.replace(/\.zip$/, '.pdf'), { type: 'application/pdf' });
      }
      const text = `Te comparto el proyecto «${project.name}» de PlanMark. Ábrelo aquí y elige este archivo: ${url}`;
      let sent;
      try {
        // Chrome no comparte más de 50 MB de una vez (nº 224): un proyecto mayor se descarga para enviarlo a mano
        sent = pdfFile.size > (self.__PLANMARK_SHARE_MAX || SHARE_MAX) ? null : await shareFile(pdfFile, { title: project.name, text });
      } catch (err) {
        if (err?.name !== 'NotAllowedError') throw err;
        // Preparar la copia tardó: el navegador pide otro toque para abrir «Compartir»
        status.textContent = `Copia lista (${fmtSize(pdfFile.size)}): vuelve a tocar el botón para enviarla.`;
        return;
      }
      if (sent) status.textContent = `✓ Copia enviada (${fmtSize(pdfFile.size)}).`;
      else if (sent === false) status.textContent = '';
      else {
        // El navegador no deja compartir archivos (p. ej. algunos de PC): se descarga para enviarla a mano
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(zipFile), download: zipFile.name });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
        const big = pdfFile.size > (self.__PLANMARK_SHARE_MAX || SHARE_MAX) ? 'Pesa más de 50 MB, lo máximo que Chrome deja compartir. ' : '';
        status.innerHTML = `${big}✓ Guardada en <strong>Descargas</strong> como ${esc(zipFile.name)} (${esc(fmtSize(zipFile.size))}). Envíala por WhatsApp
          (📎 › Documento) o por correo, junto con el enlace de abajo.`;
      }
    } catch (err) {
      logError('Compartir proyecto')(err);
      status.textContent = 'No se pudo preparar la copia.';
      toast(err.message || 'No se pudo preparar la copia', 'error');
    } finally {
      btn.disabled = false;
    }
  });
  el.querySelector('[data-sh=copy]').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast('Enlace copiado', 'ok', { important: true, key: 'share-link' });
    } catch {
      el.querySelector('.share-link input').select();
    }
  });
  el.querySelector('[data-sh=link]')?.addEventListener('click', () =>
    navigator.share({ title: `PlanMark · ${project.name}`, text: `Abre PlanMark para recibir el proyecto «${project.name}»:`, url }).catch(() => {})
  );
}
