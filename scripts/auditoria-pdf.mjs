// Genera el PDF de un informe de auditoría a partir de su HTML con el Chromium de Playwright (nº 237 y 255).
// Uso: node scripts/auditoria-pdf.mjs [auditoria-completa-2026-12] [v259]   → docs/PlanMark-<nombre>.pdf
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const [name = 'auditoria-2026-12', version = 'v243'] = process.argv.slice(2);
const html = fileURLToPath(new URL(`../docs/${name}.html`, import.meta.url));
const out = fileURLToPath(new URL(`../docs/PlanMark-${name}.pdf`, import.meta.url));
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`file://${html}`);
await page.evaluate(() => document.fonts.ready);
await page.pdf({
  path: out,
  format: 'A4',
  printBackground: true,
  preferCSSPageSize: true,
  displayHeaderFooter: true,
  headerTemplate: '<span></span>',
  footerTemplate: `<div style="width:100%;font-size:8px;color:#8a93a6;padding:0 15mm;display:flex;justify-content:space-between;font-family:Inter,sans-serif"><span>PlanMark · Auditoría interna · ${version}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
});
await browser.close();
console.log(`PDF generado: ${out}`);
