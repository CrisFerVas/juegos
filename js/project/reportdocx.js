// Informe fotográfico en Word .docx (nº 212), sin librerías: un .docx es un zip (core/zip.js) con unos pocos XML de Office
// Open XML. Mismo contenido que el PDF (reportpdf.js), pero editable: el usuario puede cambiar textos, quitar fotos o añadir
// su membrete antes de enviarlo. Las fotos van de dos en dos en una tabla sin bordes, con su pie (número, fecha y hora).
import { blobZip } from '../core/zip.js';

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const EMU = 12700; // por punto
const CW = 481.9; // ancho útil en puntos (A4 con márgenes de 2 cm)
const BAD = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const xml = (s) => String(s ?? '').replace(BAD, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hex = (c) => String(c || '#000000').replace('#', '').slice(0, 6).toUpperCase();

/** Un trozo de texto con formato; los saltos de línea pasan a <w:br/>. */
const run = (t, { b = false, size = 0, color = '' } = {}) => {
  const pr = `${b ? '<w:b/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}${size ? `<w:sz w:val="${Math.round(size * 2)}"/>` : ''}`;
  return String(t ?? '').split(/\r?\n/).map((ln, i) => `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${xml(ln)}</w:t></w:r>`).join('');
};
const para = (runs, { style = '', after = 80, keep = false, border = '', align = '' } = {}) =>
  `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${keep ? '<w:keepNext/>' : ''}${border}<w:spacing w:after="${after}"/>${align ? `<w:jc w:val="${align}"/>` : ''}</w:pPr>${runs}</w:p>`;

export async function buildReportDocx(report) {
  const media = []; // { name, blob }
  const rels = [];
  let pic = 0;
  const image = (img, wPt, hPt) => {
    pic++;
    const rid = `rIdImg${pic}`;
    media.push({ name: `word/media/foto${pic}.jpg`, blob: img.blob });
    rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/foto${pic}.jpg"/>`);
    const cx = Math.round(wPt * EMU), cy = Math.round(hPt * EMU);
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${pic}" name="Foto ${pic}"/>
<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>
<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${pic}" name="foto${pic}.jpg"/><pic:cNvPicPr/></pic:nvPicPr>
<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>
</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  };
  const noBorders = '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
  /** Tabla sin bordes; `widths` = ancho de cada columna en puntos. */
  const table = (widths, rows) => {
    const tw = widths.map((w) => Math.round(w * 20));
    return `<w:tbl><w:tblPr><w:tblW w:w="${tw.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${noBorders}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr>
<w:tblGrid>${tw.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>
${rows.map((cells) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells.map((c, i) => `<w:tc><w:tcPr><w:tcW w:w="${tw[i]}" w:type="dxa"/></w:tcPr>${c || '<w:p/>'}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
  };

  const body = [];
  if (report.logos?.company || report.logos?.client) {
    const logoCell = (img, align = '') => {
      if (!img) return '';
      const k = Math.min(150 / img.w, 42 / img.h);
      return para(image(img, img.w * k, img.h * k), { after: 0, align });
    };
    body.push(table([CW / 2, CW / 2], [[logoCell(report.logos.company), logoCell(report.logos.client, 'right')]]));
    body.push(para('', { after: 120, border: '<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="CBD5E1"/></w:pBdr>' }));
  }
  body.push(para(run(report.title), { style: 'Title' }));
  body.push(para(run(report.subtitle, { size: 13, color: '64748B' }), { after: 200 }));
  body.push(table([100, CW - 100], report.info.map(([k, v]) => [para(run(k, { b: true, size: 9, color: '64748B' }), { after: 40 }), para(run(v), { after: 40 })])));
  body.push(para('', { after: 120, border: '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFCADB"/></w:pBdr>' }));

  const colW = (CW - 14) / 2;
  const photoCell = (p) => {
    if (!p) return para(run('Sin foto', { size: 8.5, color: '94A3B8' }), { after: 120 });
    const k = Math.min(colW / p.image.w, 280 / p.image.h);
    return para(image(p.image, p.image.w * k, p.image.h * k), { after: 20 }) + para(run(p.caption, { size: 8.5, color: '64748B' }), { after: 120 });
  };
  for (const s of report.sections) {
    if (s.heading) {
      body.push(para(run(s.heading), { style: 'Heading1', keep: true }));
      continue;
    }
    body.push(para(run(s.title), { style: 'Heading2', keep: true, border: `<w:pBdr><w:left w:val="single" w:sz="24" w:space="6" w:color="${hex(s.color)}"/></w:pBdr>` }));
    if (s.meta.length) body.push(para(s.meta.map(([k, v], i) => `${i ? run('   ·   ', { size: 9, color: '94A3B8' }) : ''}${run(`${k}: `, { b: true, size: 9, color: '64748B' })}${run(v, { size: 9, color: '334155' })}`).join(''), { keep: true }));
    if (s.text) body.push(para(run(s.text), { after: 120 }));
    if (s.plan?.image) {
      const w = 230, h = (w * s.plan.image.h) / s.plan.image.w;
      body.push(table([w + 10, CW - w - 10], [[
        para(image(s.plan.image, w, h), { after: 0 }),
        para(run('Ubicación en el plano', { b: true }), { after: 40 }) + para(run(s.plan.name), { after: 40 }) + para(run('La marca señala el punto exacto en el plano.', { size: 8.5, color: '64748B' })),
      ]]));
      body.push(para('', { after: 60 }));
    } else if (s.plan) body.push(para(run(`Plano: ${s.plan.name}`, { size: 9, color: '64748B' })));
    if (s.pairs?.length) {
      const pairRows = [[
        para(run('ANTES · Observación', { b: true, size: 9, color: 'B91C1C' }), { after: 60 }),
        para(run('DESPUÉS · Levantamiento', { b: true, size: 9, color: '15803D' }), { after: 60 }),
      ]];
      for (const pair of s.pairs) pairRows.push([photoCell(pair.before), photoCell(pair.after)]);
      body.push(table([CW / 2, CW / 2], pairRows));
    }
    const rows = [];
    for (let i = 0; i < s.photos.length; i += 2) {
      rows.push(s.photos.slice(i, i + 2).map(photoCell));
    }
    for (const r of rows) if (r.length < 2) r.push('');
    if (rows.length) body.push(table([CW / 2, CW / 2], rows));
    if (s.videos) body.push(para(run(`${s.videos} vídeo(s) no incluidos (se pueden ver en la app)`, { size: 8.5, color: '64748B' })));
    if (s.checklist.length) {
      body.push(para(run(`Lista de verificación (${s.checklist.filter((c) => c.done).length}/${s.checklist.length})`, { b: true }), { keep: true, after: 40 }));
      for (const c of s.checklist) body.push(para(run(`${c.done ? '☑' : '☐'} ${c.text}`, { size: 9 }), { after: 30 }));
    }
    if (s.comments.length) {
      body.push(para(run('Comentarios', { b: true }), { keep: true, after: 40 }));
      for (const c of s.comments) body.push(para(`${run(`${c.by || ''} (${c.at}): `, { b: true, size: 9 })}${run(c.text, { size: 9 })}`, { after: 40 }));
    }
    body.push(para('', { after: 160, border: '<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="E2E8F0"/></w:pBdr>' }));
  }

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">
<w:body>${body.join('\n')}
<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>
</w:body></w:document>`;
  const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="9638"/></w:tabs></w:pPr>
${run(`PlanMark · ${report.subtitle}`, { size: 8, color: '64748B' })}<w:r><w:rPr><w:sz w:val="16"/><w:color w:val="64748B"/></w:rPr><w:tab/><w:t xml:space="preserve">Página </w:t></w:r>
<w:r><w:rPr><w:sz w:val="16"/><w:color w:val="64748B"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="64748B"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="64748B"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="64748B"/></w:rPr><w:t>1</w:t></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="64748B"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r>
</w:p></w:ftr>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:color w:val="0F172A"/><w:lang w:val="es-PE"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="40"/></w:pPr><w:rPr><w:b/><w:sz w:val="44"/><w:color w:val="0F172A"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="1E3A8A"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="120" w:after="60"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
</w:styles>`;
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const parts = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`],
    ['docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${xml(`${report.title} - ${report.subtitle}`)}</dc:title><dc:creator>PlanMark</dc:creator>
<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`],
    ['word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
${rels.join('\n')}
</Relationships>`],
    ['word/document.xml', document],
    ['word/styles.xml', styles],
    ['word/footer1.xml', footer],
  ];
  const zip = await blobZip([...parts.map(([name, txt]) => ({ name, blob: new Blob([txt]) })), ...media]);
  return new Blob([zip], { type: DOCX_TYPE });
}
