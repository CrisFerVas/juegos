// Ejemplos animados de los tutoriales (nº 187): una serie de «fotogramas» SVG que se suceden como un vídeo corto
// (solo CSS, sin temporizadores: se para solo al cerrar el tutorial). Dibujos propios, sin datos del usuario.

/** Monta el «vídeo»: 6 fotogramas `{ svg, caption }` (el CSS reparte el ciclo en sextos); cada uno dura `secs` segundos. */
function demoHTML(frames, secs = 1.7) {
  const total = frames.length * secs;
  return `
    <div class="tut-demo" role="img" aria-label="Ejemplo animado: ${frames.map((f, i) => `${i + 1}. ${f.caption}`).join(' ')}" style="--demo-total:${total}s">
      ${frames.map((f, i) => `
        <div class="tut-demo-frame" style="animation-delay:${(i * secs).toFixed(2)}s">
          <svg viewBox="0 0 320 160" aria-hidden="true">${f.svg}</svg>
          <p class="tut-demo-cap"><span>${i + 1}</span><em>${f.caption}</em></p>
        </div>`).join('')}
      <div class="tut-demo-bar"><i></i>${frames.slice(1).map((_, i) => `<b style="left:${(((i + 1) / frames.length) * 100).toFixed(2)}%"></b>`).join('')}</div>
    </div>`;
}

// ---------- Recortar resaltado ----------
// Un plano con un ducto que acaba en una unidad (UMA); el resaltado amarillo se pasa del final del ducto.
const PLAN = `
  <rect x="0" y="0" width="320" height="160" fill="#f8fafc"/>
  <g stroke="#e2e8f0" stroke-width="1">${[40, 80, 120].map((y) => `<path d="M0 ${y}H320"/>`).join('')}${[64, 128, 192, 256].map((x) => `<path d="M${x} 0V160"/>`).join('')}</g>
  <rect x="34" y="62" width="168" height="26" fill="#fff" stroke="#475569" stroke-width="2"/>
  <path d="M60 62v26M100 62v26M140 62v26M180 62v26" stroke="#94a3b8" stroke-width="1"/>
  <rect x="210" y="46" width="70" height="58" rx="4" fill="#fff" stroke="#475569" stroke-width="2"/>
  <text x="245" y="80" font-size="13" font-weight="700" text-anchor="middle" fill="#475569" font-family="system-ui,sans-serif">UMA</text>`;
const HL = (x2 = 286) => `<path d="M34 75H${x2}" stroke="#facc15" stroke-opacity=".62" stroke-width="24" stroke-linecap="butt"/>`;
const finger = (x, y, press = false) => `
  <circle cx="${x}" cy="${y}" r="${press ? 9 : 11}" fill="rgba(59,130,246,.32)" stroke="#2563eb" stroke-width="2"/>
  ${press ? `<circle cx="${x}" cy="${y}" r="17" fill="none" stroke="#2563eb" stroke-opacity=".45" stroke-width="2"/>` : ''}`;
// Recuadro de recorte: fuera oscurecido, borde y 8 tiradores (como en la app)
const cropBox = (x, y, w, h) => {
  const hs = [[x, y], [x + w / 2, y], [x + w, y], [x + w, y + h / 2], [x + w, y + h], [x + w / 2, y + h], [x, y + h], [x, y + h / 2]];
  return `
    <path d="M0 0H320V160H0Z M${x} ${y}V${y + h}H${x + w}V${y}Z" fill="rgba(15,23,42,.45)" fill-rule="evenodd"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="6 4"/>
    ${hs.map(([a, b]) => `<circle cx="${a}" cy="${b}" r="4.5" fill="#fff" stroke="#2563eb" stroke-width="2"/>`).join('')}`;
};
// Botones de abajo («Borrar dentro» / «Dejar solo dentro»)
const buttons = (pressed = false) => `
  <g font-family="system-ui,sans-serif" font-size="11" font-weight="650">
    <rect x="56" y="126" width="104" height="26" rx="13" fill="${pressed ? '#2563eb' : '#fff'}" stroke="#2563eb" stroke-width="1.5"/>
    <text x="108" y="143" text-anchor="middle" fill="${pressed ? '#fff' : '#1e3a8a'}">✂ Borrar dentro</text>
    <rect x="168" y="126" width="112" height="26" rx="13" fill="#fff" stroke="#94a3b8" stroke-width="1.5"/>
    <text x="224" y="143" text-anchor="middle" fill="#334155">⬚ Dejar solo dentro</text>
  </g>`;
// Barra de anotar con el desplegable del lápiz abierto y «Recortar» marcado
const CLIP_ICON = '<path d="M6 2v14a2 2 0 0 0 2 2h14" /><path d="M18 22V8a2 2 0 0 0-2-2H2" />';
const toolMenu = `
  <rect x="284" y="14" width="28" height="132" rx="14" fill="#1e293b"/>
  ${[30, 58, 86, 114].map((y) => `<circle cx="298" cy="${y}" r="6" fill="#475569"/>`).join('')}
  <rect x="104" y="44" width="172" height="40" rx="12" fill="#1e293b"/>
  ${[0, 1, 2, 3, 4].map((k) => `<rect x="${112 + k * 32}" y="50" width="28" height="28" rx="8" fill="${k === 3 ? '#2563eb' : '#334155'}"/>`).join('')}
  <g stroke="#cbd5e1" stroke-width="2" fill="none" stroke-linecap="round">
    <path d="M119 72l12-12 3 3-12 12h-3z"/>
    <path d="M151 72h12" stroke="#facc15" stroke-width="5" stroke-opacity=".8"/>
    <path d="M182 72l4-14 12 3 2 11z" fill="rgba(250,204,21,.45)"/>
    <path d="M247 74h12M244 69l8-8a2 2 0 0 1 3 0l3 3a2 2 0 0 1 0 3l-8 8h-4z"/>
  </g>
  <g transform="translate(210 52)" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">${CLIP_ICON}</g>`;
const cross = `<g stroke="#dc2626" stroke-width="2.5" fill="none"><circle cx="248" cy="75" r="30" stroke-dasharray="5 4"/></g>`;
const check = `<g transform="translate(286 22)"><circle r="14" fill="#16a34a"/><path d="M-6 0l4 4 8-9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`;

export const CLIP_DEMO = demoHTML([
  { caption: 'El resaltado se pasa del final del ducto.', svg: PLAN + HL() + cross },
  { caption: 'En el lápiz ▾ elige <b>Recortar</b>.', svg: PLAN + HL() + toolMenu + finger(228, 70) },
  { caption: 'Aparece un recuadro sobre el plano.', svg: PLAN + HL() + cropBox(130, 46, 70, 58) + buttons() },
  { caption: 'Arrástralo y ajústalo a lo que sobra.', svg: PLAN + HL() + cropBox(204, 52, 86, 46) + finger(247, 75) + buttons() },
  { caption: 'Toca <b>Borrar dentro</b>.', svg: PLAN + HL() + cropBox(204, 52, 86, 46) + buttons(true) + finger(108, 139, true) },
  { caption: 'Listo: el resaltado acaba en el ducto.', svg: PLAN + HL(204) + check },
]);
