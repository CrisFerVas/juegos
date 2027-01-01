// Plantilla HTML del visor de planos (barra superior, ventanas de capas y menú, lienzo, barras de herramientas y de
// anotación, comparación). Separada de viewer.js en la auditoría (nº 80); la lógica sigue en viewer.js.

import { STATUSES } from '../core/db.js';
import { esc } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { MARKUP_TOOLS, MARKUP_COLORS, MARKUP_WIDTHS } from '../plans/markup.js';
import { normPath } from '../plans/folders.js';
import { ICON_LINK, ICON_ATTACH } from '../plans/linkpins.js';
import { sheetLabel } from './sheetpicker.js';

export const TOOL = Object.fromEntries(MARKUP_TOOLS.map((t) => [t.id, t]));
const railTool = (id) => `<button class="rail-btn" data-tool="${id}" title="${TOOL[id].n}" aria-label="${TOOL[id].n}">${TOOL[id].i}</button>`;
/** Botón de la barra que despliega a su izquierda las herramientas de un grupo (muestra la última usada). */
const railGroup = (id, label, tools) => `
  <div class="rail-group" data-group="${id}">
    <button class="rail-btn" data-group-btn="${id}" title="${label}" aria-label="${label}">${TOOL[tools[0]].i}</button>
    <div class="flyout">${tools.map((t) => `<button class="markup-tool" data-tool="${t}" title="${TOOL[t].n}" aria-label="${TOOL[t].n}">${TOOL[t].i}</button>`).join('')}</div>
  </div>`;

export function viewerHTML({ ctx, sheet, src, W, H, versions, docSiblings, pageIdx, pageHref, vDate, backHref = '' }) {
  return `
    <div class="viewer">
      <div class="viewer-toolbar">
        <a class="icon-btn" id="viewer-back" href="${esc(backHref) || `#/p/${ctx.project.id}/plans${normPath(sheet.folder) ? `?f=${encodeURIComponent(normPath(sheet.folder))}` : ''}`}" title="${backHref ? 'Volver' : 'Volver a la carpeta del plano'}" aria-label="Volver">${icon('back')}</a>
        <button id="sheet-switch" class="sheet-switch" type="button" aria-label="Cambiar de plano" aria-haspopup="listbox" aria-expanded="false">
          <span class="sheet-switch-name">${esc(sheetLabel(sheet))}</span>${icon('chevronDown', 18)}
        </button>
        <button class="icon-btn focus-btn" id="focus-toggle" title="Ver solo el plano (F)" aria-label="Ver solo el plano" aria-pressed="false">${icon('focus')}</button>
        <button class="icon-btn" id="filters-toggle" title="Qué mostrar en el plano" aria-label="Capas y filtros" aria-expanded="false">${icon('eye')}</button>
        <a class="icon-btn" href="#/" title="Inicio: todos los proyectos" aria-label="Inicio: todos los proyectos">${icon('home')}</a>
        <button class="icon-btn" id="viewer-more" title="Más opciones" aria-label="Más opciones" aria-expanded="false">${icon('more')}</button>
        <div class="viewer-pop status-filters" role="group" aria-label="Qué mostrar en el plano">
          <p class="pop-title">Tareas por estado</p>
          <div class="pop-chips">
            ${STATUSES.map((s) => `<button class="chip active" data-filter="${s.id}" style="--c:${s.color}" title="${s.label}">${s.label}</button>`).join('')}
          </div>
          <p class="pop-title">Capas</p>
          <div class="pop-chips">
            <button class="chip active" id="filter-photos" style="--c:var(--muted)" title="Mostrar u ocultar las fotos">Fotos</button>
            <button class="chip active hidden" id="filter-rfi" style="--c:var(--muted)" title="Mostrar u ocultar los RFI">RFI</button>
            <button class="chip active" id="filter-links" style="--c:var(--muted)" title="Mostrar u ocultar los enlaces y adjuntos">Enlaces y adjuntos</button>
            <button class="chip active hidden" id="filter-equip" style="--c:var(--muted)" title="Equipos y otros elementos agregados en el plano: tócalos para ver su ficha">Equipos</button>
            <button class="chip active hidden" id="filter-board" style="--c:var(--muted)" title="Tableros agregados en el plano: tócalos para ver su ficha">Tableros</button>
            <button class="chip active hidden" id="filter-runs" style="--c:var(--muted)" title="Recorridos de metrado y su avance pintado">Metrados</button>
            <button class="chip active hidden" id="filter-autolinks" style="--c:var(--muted)" title="Códigos de otros planos escritos en este (p. ej. «VER A-501»): tócalos para abrir ese plano">Citas a otros planos</button>
            <button class="chip active" id="markup-visible" style="--c:var(--muted)" title="Ocultar anotaciones" aria-pressed="true">Anotaciones</button>
          </div>
          <div id="color-filter-box" class="hidden">
            <p class="pop-title">Anotaciones por color</p>
            <div class="pop-chips" id="color-filters" role="group" aria-label="Mostrar u ocultar anotaciones por color"></div>
          </div>
        </div>
        <div class="viewer-pop viewer-menu" id="viewer-menu" role="menu">
          <button class="action-item" id="toggle-list" role="menuitem">${icon('list')}<span>Lista de tareas del plano</span></button>
          ${versions.length ? `<button class="action-item" id="compare-btn" role="menuitem">${icon('compare')}<span>Comparar versiones</span></button>` : ''}
          <button class="action-item" id="export-pdf" role="menuitem">${icon('download')}<span>Descargar PDF con anotaciones</span></button>
          ${sheet.pdfFileId ? `<button class="action-item" id="find-text" role="menuitem">${icon('search')}<span>Buscar texto en el plano</span></button>` : ''}
          ${sheet.pdfFileId ? `<button class="action-item" id="ocr-text" role="menuitem">${icon('search')}<span>Reconocer texto dibujado (OCR)</span></button>` : ''}
          <button class="action-item write" id="menu-calibrate" role="menuitem">${TOOL.calibrate.i}<span>Calibrar escala del plano</span></button>
          <button class="action-item" id="zoom-fit" role="menuitem">${icon('fit')}<span>Ajustar a la pantalla</span></button>
        </div>
      </div>
      <div class="viewer-main">
        <div class="viewer-canvas" id="canvas">
          <button type="button" class="viewer-exit-full" id="exit-full" title="Salir de la pantalla completa" aria-label="Salir de la pantalla completa">${icon('unfocus')}</button>
          <div class="stage" id="stage" style="width:${W}px;height:${H}px">
            <img ${src ? `src="${src}"` : ''} alt="${esc(sheet.name)}" draggable="false" />
            <div class="pins" id="pins"></div>
            <div class="find-hits" id="find-hits" aria-hidden="true"></div>
            <div class="auto-links" id="auto-links"></div>
            <div class="equip-links" id="equip-links"></div>
          </div>
          <div class="find-bar hidden" id="find-bar" role="status">
            <span class="find-q"></span><span class="find-n"></span>
            <button type="button" class="icon-btn" data-find="-1" aria-label="Anterior">${icon('chevronUp', 18)}</button>
            <button type="button" class="icon-btn" data-find="1" aria-label="Siguiente">${icon('chevronDown', 18)}</button>
            <button type="button" class="icon-btn" data-find="close" aria-label="Cerrar la búsqueda">${icon('close', 18)}</button>
          </div>
          <div class="viewer-hint hidden" id="hint"></div>
          <div class="run-bar hidden" id="run-bar" role="toolbar" aria-label="Metrado">
            <span class="run-swatch" id="run-swatch"></span>
            <div class="run-text"><b id="run-title"></b><span id="run-info" aria-live="polite"></span>
              <button type="button" class="run-scale hidden" id="run-scale">Sin escala · Ponerla</button></div>
            <button type="button" class="btn btn-sm hidden" id="run-meters" title="Escribir la distancia"><span></span>${icon('pencil', 14)}</button>
            <button type="button" class="icon-btn" id="run-undo" title="Deshacer (Retroceso)" aria-label="Deshacer">${icon('undo')}</button>
            <button type="button" class="btn btn-primary btn-sm" id="run-finish">Terminar</button>
            <button type="button" class="icon-btn" id="run-close" title="Salir (Esc)" aria-label="Salir del metrado">${icon('close', 18)}</button>
          </div>
          <div class="tool-rail" id="view-rail" role="toolbar" aria-label="Herramientas del plano">
            <div class="rail-tools">
              <button class="rail-btn write" id="add-mode" title="Crear una tarea en el plano" aria-label="Nueva tarea">${icon('pin')}</button>
              <button class="rail-btn write" id="rfi-mode" title="RFI: pedir información sobre un punto del plano" aria-label="Nuevo RFI">${icon('rfi')}</button>
              <div class="rail-group write" data-vgroup="equip">
                <button class="rail-btn" id="equip-btn" title="Agregar: equipo, tablero…" aria-label="Agregar equipo, tablero u otro elemento" aria-expanded="false">${icon('plus')}</button>
                <div class="flyout flyout-labeled equip-menu" id="equip-menu" role="menu" aria-label="Agregar"></div>
              </div>
              <div class="rail-group write" data-vgroup="runs">
                <button class="rail-btn" id="run-btn" title="Metrados (beta): trazar recorridos y pintar el avance" aria-label="Metrados" aria-expanded="false">${icon('tape')}</button>
                <div class="flyout flyout-labeled run-menu" id="run-menu" role="menu" aria-label="Metrados"></div>
              </div>
              <div class="rail-group write" data-vgroup="links">
                <button class="rail-btn" id="links-btn" title="Enlaces y adjuntos" aria-label="Enlaces y adjuntos" aria-expanded="false">${ICON_LINK}</button>
                <div class="flyout flyout-labeled">
                  <button class="flyout-item" id="link-mode">${ICON_LINK}<span>Enlace a otro plano</span></button>
                  <button class="flyout-item" id="attach-mode">${ICON_ATTACH}<span>Adjuntar video o archivo</span></button>
                </div>
              </div>
              <button class="rail-btn write" id="photo-mode" title="Añadir fotos en un punto del plano" aria-label="Foto">${icon('camera')}</button>
              <button class="rail-btn write" id="markup-mode" title="Dibujar, escribir y medir sobre el plano" aria-label="Anotar">${icon('pencil')}</button>
              <div class="rail-group write" data-vgroup="scale">
                <button class="rail-btn" id="scale-rail-btn" title="Calibrar escala y medir" aria-label="Calibrar escala y medir" aria-expanded="false">${TOOL.measure.i}</button>
                <div class="flyout flyout-labeled" role="menu" aria-label="Calibrar y medir">
                  <button class="flyout-item" id="scale-calibrate" role="menuitem">${TOOL.calibrate.i}<span>Calibrar escala</span></button>
                  <button class="flyout-item" data-quick-measure="measure" role="menuitem">${TOOL.measure.i}<span>Medir distancia</span></button>
                  <button class="flyout-item" data-quick-measure="path" role="menuitem">${TOOL.path.i}<span>Medir recorrido</span></button>
                  <button class="flyout-item" data-quick-measure="area" role="menuitem">${TOOL.area.i}<span>Medir área</span></button>
                </div>
              </div>
              <span class="rail-sep write"></span>
              <button class="rail-btn write" id="hist-undo" title="Deshacer la última acción" aria-label="Deshacer" disabled>${icon('undo')}</button>
              <button class="rail-btn write" id="hist-redo" title="Rehacer" aria-label="Rehacer" disabled>${icon('redo')}</button>
              <span class="rail-sep desk-only"></span>
              <button class="rail-btn desk-only" id="zoom-in" title="Acercar" aria-label="Acercar">${icon('zoomIn')}</button>
              <button class="rail-btn desk-only" id="zoom-out" title="Alejar" aria-label="Alejar">${icon('zoomOut')}</button>
            </div>
            <button class="rail-btn rail-toggle" id="rail-toggle" title="Plegar la barra" aria-label="Plegar o desplegar la barra de herramientas" aria-expanded="true">${icon('chevronDown')}</button>
          </div>
          ${docSiblings.length > 1 ? `
          <nav class="page-nav" aria-label="Páginas del documento">
            ${pageIdx > 0 ? `<a class="page-nav-btn" href="${pageHref(pageIdx - 1)}" aria-label="Página anterior">${icon('chevronRight')}</a>` : '<span class="page-nav-btn off"></span>'}
            <span class="page-nav-label">Pág. ${pageIdx + 1} / ${docSiblings.length}</span>
            ${pageIdx < docSiblings.length - 1 ? `<a class="page-nav-btn" href="${pageHref(pageIdx + 1)}" aria-label="Página siguiente">${icon('chevronRight')}</a>` : '<span class="page-nav-btn off"></span>'}
          </nav>` : ''}
          <button class="version-chip" id="version-chip" ${versions.length ? '' : 'disabled'} title="${versions.length ? 'Comparar con versiones anteriores' : 'Versión actual del plano'}">
            <span>V${sheet.version || 1}${sheet.uploadedAt || sheet.createdAt ? ` - Subido: ${vDate.format(sheet.uploadedAt || sheet.createdAt)}` : ''}</span>${versions.length ? icon('chevronUp', 18) : ''}
          </button>
          ${versions.length ? `
          <div class="compare-bar hidden" id="compare-bar" role="toolbar" aria-label="Comparar versiones">
            <label class="compare-pick">v${sheet.version || 1} (actual) frente a
              <select id="compare-version">${versions.map((v) => `<option value="${v.version}">v${v.version}${v.uploadedAt ? ` · ${vDate.format(v.uploadedAt)}` : ''}</option>`).join('')}</select>
            </label>
            <div class="seg-toggle" role="group" aria-label="Modo de comparación">
              <button data-cmode="overlay" class="active">Superposición</button>
              <button data-cmode="curtain">Cortina</button>
            </div>
            <div class="compare-legend" id="compare-legend">
              <span><i style="background:#ff0000"></i>Eliminado</span>
              <span><i style="background:#0000ff"></i>Nuevo</span>
              <span><i style="background:#a3a3a3"></i>Sin cambios</span>
            </div>
            <button class="icon-btn" id="compare-close" title="Cerrar comparación" aria-label="Cerrar comparación">✕</button>
          </div>` : ''}
          <div class="markup-bar hidden" id="sel-bar" role="toolbar" aria-label="Anotación seleccionada">
            <div class="markup-group sel-head"><span class="sel-label">Seleccionada</span><div class="sel-info" id="sel-info" aria-live="polite"></div></div>
            <div class="markup-group">
              ${MARKUP_COLORS.map((c) => `<button class="markup-color" data-sel-color="${c.c}" style="--mc:${c.c}" title="${c.n}" aria-label="Cambiar a ${c.n}"></button>`).join('')}
            </div>
            <div class="markup-group">
              <button class="markup-tool" id="sel-copy" title="Copiar anotación (la copia queda seleccionada para moverla)" aria-label="Copiar anotación"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg></button>
              <button class="markup-tool" id="sel-delete" title="Eliminar anotación" aria-label="Eliminar anotación"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>
              <button class="btn btn-primary btn-sm" id="sel-done">Listo</button>
            </div>
          </div>
          <div class="markup-layer hidden" id="markup-bar" role="toolbar" aria-label="Herramientas de anotación">
            <div class="tool-rail markup-rail">
              <div class="rail-tools">
                ${railTool('hand')}
                ${railGroup('draw', 'Lápiz, rotulador, resaltar zona, recortar resaltado y borrador', ['pen', 'marker', 'zone', 'clip', 'eraser'])}
                ${railGroup('shapes', 'Líneas y formas', ['line', 'polyline', 'arrow', 'rect', 'ellipse', 'cloud'])}
                ${railTool('text')}
                ${railGroup('measure', 'Medir y calibrar', ['measure', 'path', 'area', 'calibrate'])}
                <div class="rail-group" data-group="style">
                  <button class="rail-btn rail-color" data-group-btn="style" title="Color y grosor" aria-label="Color y grosor"><span class="color-dot"></span></button>
                  <div class="flyout flyout-style">
                    <div class="flyout-colors">${MARKUP_COLORS.map((c) => `<button class="markup-color" data-color="${c.c}" style="--mc:${c.c}" title="${c.n}" aria-label="Color ${c.n}"></button>`).join('')}</div>
                    <div class="flyout-widths">${MARKUP_WIDTHS.map((w) => `<button class="markup-width" data-width="${w.w}" title="${w.n}" aria-label="Grosor ${w.n}"><span style="height:${w.w + 1}px"></span></button>`).join('')}</div>
                  </div>
                </div>
                <span class="rail-sep"></span>
                <button class="rail-btn" id="markup-undo" title="Deshacer" aria-label="Deshacer">${icon('undo')}</button>
                <button class="rail-btn" id="markup-redo" title="Rehacer" aria-label="Rehacer">${icon('redo')}</button>
              </div>
              <button class="rail-btn rail-done" id="markup-done" title="Terminar de anotar" aria-label="Listo">${icon('check')}</button>
            </div>
            <div class="markup-ctx">
              <button class="scale-chip" id="scale-chip" title="Escala del plano para las mediciones">Sin escala</button>
              <button class="btn btn-sm btn-primary hidden" id="markup-finish">Terminar</button>
              <button class="btn btn-sm hidden clip-btn" id="clip-cut" title="Borra el resaltado que queda dentro del recuadro">✂ Borrar dentro</button>
              <button class="btn btn-sm hidden clip-btn" id="clip-keep" title="Deja solo el resaltado que queda dentro del recuadro">⬚ Dejar solo dentro</button>
            <button class="btn btn-sm hidden clip-btn" id="clip-help" title="Cómo funciona el recorte (vídeo)" aria-label="Vídeo del recorte">${icon('play', 16)} Ver vídeo</button>
            </div>
          </div>
        </div>
        <aside class="viewer-list" id="list"></aside>
      </div>
    </div>`;
}
