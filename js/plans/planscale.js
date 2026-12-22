// Qué escala usa cada plano (nº 233 y 236). Siempre la pone el usuario: la propia del plano o la general del proyecto.
// La app ya no lee la escala escrita en el plano (nº 222, quitado en el nº 236): las que se guardaron así (`calibration.auto`) se ignoran.

// Escalas habituales en planos, para redondear una medida hecha a mano
const COMMON = [10, 15, 20, 25, 30, 40, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 7500, 10000];

// ---------- Escala general del proyecto (nº 233) ----------
// `project.planScale = { n, mPerPx, w, h, sheetId, sheetName, reference, by, at }`:
//  · `n`: escala real (1:n) medida sobre un plano PDF. Vale para cualquier tamaño de papel, porque se aplica al ancho de cada uno.
//  · `mPerPx`, `w`, `h`: cuando se midió en un plano de imagen (sin papel conocido): solo vale para imágenes del mismo tamaño.

const isGeneral = (g) => !!(g && (g.n > 0 || g.mPerPx > 0));

/** Escala propia del plano: puesta a mano. */
export const hasOwnScale = (sheet) => !!sheet.calibration && !sheet.calibration.auto;

/** ¿La escala general sirve para este plano? (sin leer el PDF) */
export const generalFits = (sheet, g) => isGeneral(g)
  && (g.n ? !!(sheet.pageWidthMm || sheet.pdfFileId) : !sheet.pdfFileId && sheet.width === g.w && sheet.height === g.h);

/** Calibración que usa un plano: la suya o, si no tiene, la general del proyecto; null sin ninguna. */
export function calibrationOf(sheet, project, paperMm = sheet.pageWidthMm) {
  if (hasOwnScale(sheet)) return sheet.calibration;
  const g = project?.planScale;
  if (generalFits(sheet, g)) {
    if (!g.n) return { method: 'line', metersPerWidth: g.mPerPx * sheet.width, general: true };
    if (paperMm) return { method: 'scale', scale: g.n, metersPerWidth: (paperMm * g.n) / 1000, general: true };
  }
  return null;
}

/** Escala 1:N de una medida a mano: si queda a menos de un 1 % de una habitual, es esa. */
export function snapScale(n) {
  const near = COMMON.filter((c) => Math.abs(n / c - 1) <= 0.01);
  return near.length ? near.reduce((a, b) => (Math.abs(n / b - 1) < Math.abs(n / a - 1) ? b : a)) : Math.round(n * 100) / 100;
}
