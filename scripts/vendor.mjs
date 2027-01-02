// Copia las librerías externas de node_modules a vendor/ para que la app no dependa de ningún CDN (nº 110).
// Uso: npm run vendor (después de cambiar la versión de pdfjs-dist, pdf-lib, three o web-ifc en package.json).
//  - pdf.js (legacy): pdf.min.mjs + pdf.worker.min.mjs
//  - pdf-lib: pdf-lib.min.js
//  - three.js: build/three.module.min.js + los complementos que usa la app y todo lo que ellos importan
//  - web-ifc: web-ifc-api.js + web-ifc.wasm
//  - qrcode-generator: qrcode.mjs (QR de la verificación en dos pasos)
//  - tesseract.js (OCR de planos, nº 142): librería, worker, núcleo wasm LSTM (con y sin SIMD) y el español «best_int»
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { ROOT } from './project.mjs';

const NM = join(ROOT, 'node_modules');
const OUT = join(ROOT, 'vendor');
const copy = (from, to) => {
  mkdirSync(dirname(join(OUT, to)), { recursive: true });
  copyFileSync(join(NM, from), join(OUT, to));
};

rmSync(OUT, { recursive: true, force: true });

copy('pdfjs-dist/legacy/build/pdf.min.mjs', 'pdfjs/pdf.min.mjs');
copy('pdfjs-dist/legacy/build/pdf.worker.min.mjs', 'pdfjs/pdf.worker.min.mjs');
copy('pdfjs-dist/legacy/build/pdf.renderer.min.mjs', 'pdfjs/pdf.renderer.min.mjs'); // dibuja fuera del hilo principal (nº 257)
// Imágenes JPEG 2000 y JBIG2 (planos escaneados) y perfiles de color: desde pdf.js 5 van aparte
for (const f of ['openjpeg.wasm', 'jbig2.wasm', 'qcms_bg.wasm', 'LICENSE_OPENJPEG', 'LICENSE_JBIG2', 'LICENSE_QCMS']) copy(`pdfjs-dist/wasm/${f}`, `pdfjs/wasm/${f}`);
copy('pdfjs-dist/LICENSE', 'pdfjs/LICENSE');
copy('pdf-lib/dist/pdf-lib.min.js', 'pdf-lib/pdf-lib.min.js');
copy('pdf-lib/LICENSE.md', 'pdf-lib/LICENSE.md');
copy('web-ifc/web-ifc-api.js', 'web-ifc/web-ifc-api.js');
copy('web-ifc/web-ifc.wasm', 'web-ifc/web-ifc.wasm');
copy('web-ifc/LICENSE.md', 'web-ifc/LICENSE.md');
// QR de la verificación en dos pasos; la licencia (MIT, Kazuhiko Arase) va en la cabecera del archivo
copy('qrcode-generator/dist/qrcode.mjs', 'qrcode/qrcode.mjs');
// OCR (nº 142): el núcleo con el wasm dentro (.wasm.js); el navegador elige la variante SIMD o la normal
copy('tesseract.js/dist/tesseract.esm.min.js', 'tesseract/tesseract.esm.min.js');
copy('tesseract.js/dist/worker.min.js', 'tesseract/worker.min.js');
copy('tesseract.js/LICENSE.md', 'tesseract/LICENSE.md');
for (const core of ['tesseract-core-simd-lstm.wasm.js', 'tesseract-core-lstm.wasm.js']) copy(`tesseract.js-core/${core}`, `tesseract/core/${core}`);
copy('tesseract.js-core/LICENSE', 'tesseract/core/LICENSE');
// El idioma (gzip) va con extensión .wasm: la vista previa de Claude no sirve .gz ni tipos genéricos (nº 150). Tesseract reconoce
// el gzip por sus primeros bytes y lo descomprime; `ocr.js` le da la dirección con «?» para que su «/spa.traineddata» no cuente.
copy('@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz', 'tesseract/lang/spa-traineddata-gz.wasm');
copy('three/build/three.module.min.js', 'three/build/three.module.min.js');
copy('three/LICENSE', 'three/LICENSE');

// Complementos de three.js: se siguen sus importaciones relativas («three» lo resuelve el import map)
const ADDONS = ['controls/OrbitControls.js', 'loaders/GLTFLoader.js', 'loaders/FBXLoader.js', 'loaders/OBJLoader.js'];
const seen = new Set();
const walk = (rel) => {
  if (seen.has(rel)) return;
  seen.add(rel);
  const src = readFileSync(join(NM, 'three/examples/jsm', rel), 'utf8');
  copy(`three/examples/jsm/${rel}`, `three/examples/jsm/${rel}`);
  for (const m of src.matchAll(/(?:import|export)\s[^'"]*?from\s*['"](\.[^'"]+)['"]|import\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
    const spec = m[1] || m[2];
    const next = posix.normalize(posix.join(posix.dirname(rel), spec));
    if (!existsSync(join(NM, 'three/examples/jsm', next))) throw new Error(`No existe ${next} (importado por ${rel})`);
    walk(next);
  }
};
ADDONS.forEach(walk);

// Caracteres de control y U+FFFD sueltos (dentro de cadenas de pdf.js y pdf-lib) → secuencia \uXXXX equivalente: algunos alojamientos
// (p. ej. la vista previa de Claude) rechazan archivos de texto con esos bytes. Solo fuera de una barra invertida.
for (const f of ['pdfjs/pdf.min.mjs', 'pdfjs/pdf.worker.min.mjs', 'pdfjs/pdf.renderer.min.mjs', 'pdf-lib/pdf-lib.min.js', 'web-ifc/web-ifc-api.js', 'three/build/three.module.min.js']) {
  const file = join(OUT, f);
  const src = readFileSync(file, 'utf8');
  const out = src.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]/g, (c, i) => {
    // Un número par de barras son barras escapadas: el carácter va suelto
    if (/\\*$/.exec(src.slice(Math.max(0, i - 20), i))[0].length % 2) throw new Error(`${f}: carácter de control tras una barra invertida en ${i}`);
    return `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`;
  });
  if (out !== src) writeFileSync(file, out);
}
console.log(`vendor/ listo: pdf.js, pdf-lib, web-ifc y three.js con ${seen.size} complementos`);
