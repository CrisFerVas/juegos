// Genera docs/PlanMark-arquitectura.pdf a partir de docs/arquitectura.html con el Chromium de Playwright (nº 211).
// Uso: node scripts/arquitectura-pdf.mjs
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const html = fileURLToPath(new URL('../docs/arquitectura.html', import.meta.url));
const out = fileURLToPath(new URL('../docs/PlanMark-arquitectura.pdf', import.meta.url));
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
  footerTemplate: '<div style="width:100%;font-size:8px;color:#8a93a6;padding:0 15mm;display:flex;justify-content:space-between;font-family:Inter,sans-serif"><span>PlanMark · Cómo está construida la app · v217</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
});
await browser.close();
console.log(`PDF generado: ${out}`);
