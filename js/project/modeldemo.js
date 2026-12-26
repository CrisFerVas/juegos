// Proyecto de ejemplo de la app (nº 242): la «Torre Mirador» con su modelo 3D, un plano por piso dibujado con los mismos elementos y tareas en
// esos planos. Todo se genera en el dispositivo, sin descargar nada.
import { db, uid, saveFile, storeMap, deleteProject, createProject, createTask, statusOf } from '../core/db.js';
import { userName, MEMBER_COLORS } from '../core/ui.js';
import { fileToSheets } from '../media/media.js';
import { loadPdfLib } from '../plans/exportplan.js';

const FOLDER = 'Plantas';

// Edificio de oficinas «Torre Mirador» generado en el propio teléfono (js/models3d/samplebuilding.js): IFC4 de ~2.200 elementos con
// estructura, fachada, núcleo e instalaciones completas, con propiedades, cantidades y materiales en español, sin descargar
// nada. Se guarda comprimido (gzip). Sustituye a la vivienda de dos plantas (v116-v143), que sigue para las pruebas.
const SAMPLE = { id: 'torre', name: 'Torre Mirador (ejemplo)', file: 'torre-mirador-ejemplo.ifc' };

/** Guarda el edificio como modelo 3D del proyecto. Devuelve el documento creado. */
export async function addSampleModel(projectId, elements) {
  const { buildingIfc } = await import('../models3d/samplebuilding.js');
  let blob = new Blob([buildingIfc(elements)], { type: 'application/octet-stream' });
  let pack = null;
  if (typeof CompressionStream === 'function') {
    try {
      blob = await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob();
      pack = 'gz';
    } catch {
      /* sin compresión: se guarda tal cual */
    }
  }
  const doc = {
    id: uid(), projectId, name: SAMPLE.name, format: 'ifc', fileId: await saveFile(projectId, blob, pack ? `${SAMPLE.file}.gz` : SAMPLE.file),
    size: blob.size, ...(pack ? { pack } : {}), views: [], upZ: false, sample: SAMPLE.id, author: 'PlanMark', createdAt: Date.now(), updatedAt: Date.now(),
  };
  await db.put('models', doc);
  return doc;
}

/** Crea el proyecto. `onProgress(texto, 0-1)`. Si algo falla no deja un proyecto a medias. */
export async function createDemoProject(onProgress = () => {}) {
  onProgress('Generando el edificio', 0.02);
  const [{ buildingData }, { buildingPlansPdf, PLAN_SCALE }, PDFLib] = await Promise.all([
    import('../models3d/samplebuilding.js'), import('../models3d/sampleplans.js'), loadPdfLib(),
  ]);
  const project = await createProject({ name: 'Torre Mirador (ejemplo)', code: 'T3D', address: 'Edificio de ejemplo', client: 'PlanMark' });
  const pid = project.id;
  try {
    const members = [];
    for (const [i, [name, role]] of [['Laura Gómez', 'Jefa de obra'], ['Carlos Ruiz', 'Climatización'], ['Marta Díaz', 'Electricista']].entries()) {
      members.push(await db.put('members', { id: uid(), projectId: pid, name, role, company: 'Constructora (ejemplo)', email: '', phone: '', color: MEMBER_COLORS[i], createdAt: Date.now() }));
    }
    const data = buildingData();
    await addSampleModel(pid, data.elements);
    onProgress('Dibujando los planos', 0.08);
    const { blob, plans } = await buildingPlansPdf(PDFLib, data);
    const file = new File([blob], 'Torre Mirador - plantas.pdf', { type: 'application/pdf' });
    const pdfFileId = await saveFile(pid, file, file.name);
    await db.put('folders', { id: uid(), projectId: pid, path: FOLDER, createdAt: Date.now() });
    const { sheets: pages } = await fileToSheets(file, (i, total) => onProgress(`Plano ${i} de ${total}`, 0.1 + (0.85 * (i - 1)) / total));
    const sheets = [];
    for (const [i, p] of pages.entries()) {
      const { name, storey, m } = plans[i];
      await storeMap(pdfFileId, p);
      const sheet = {
        id: uid(), projectId: pid, name, folder: FOLDER, version: 1, fileId: await saveFile(pid, p.blob, name), thumbId: await saveFile(pid, p.thumb, `${name} (miniatura)`),
        width: p.width, height: p.height, pdfFileId, pdfPage: p.pdfPage, pageWidthMm: p.pageWidthMm, uploadedAt: Date.now(), uploadedBy: userName(), createdAt: Date.now(),
      };
      await db.put('sheets', sheet);
      sheets.push({ sheet, storey, m });
    }
    const fresh = await db.get('projects', pid);
    await db.put('projects', { ...fresh, sample: 'torre3d', planScale: { n: PLAN_SCALE, sheetId: sheets[0].sheet.id, sheetName: sheets[0].sheet.name, by: 'PlanMark', at: Date.now() } });
    onProgress('Creando las tareas', 0.97);
    const day = (n) => {
      const x = new Date();
      x.setDate(x.getDate() + n);
      return x.toISOString().slice(0, 10);
    };
    // El sitio de cada tarea en el plano sale del elemento del edificio (`el`). `due`: días hasta el vencimiento
    const examples = [
      { el: 'Caja VAV-3 · Planta 3', title: 'Falta soporte en la caja VAV-3', status: 'p1', category: 'Climatización', a: 1, due: -2 },
      { el: 'Conducto principal de retorno · Planta 3', title: 'Aislar el ducto de retorno', status: 'p2', category: 'Climatización', a: 1, due: 3 },
      { el: 'Desagüe de condensados (interferencia con viga)', title: 'El desagüe de condensados atraviesa la viga', status: 'p1', category: 'Fontanería', a: 0, due: 1 },
      { el: 'Cuadro secundario de planta · Planta 1', title: 'Rotular el tablero del piso', status: 'p3', category: 'Electricidad', a: 2, due: 10 },
      { el: 'Pilar C2 · Planta baja', title: 'Reparar golpe en la columna C2', status: 'verified', category: 'Estructura', a: 0, due: -12 },
      { el: 'Cuadro general de baja tensión', title: 'Ordenar cables del tablero general', status: 'done', category: 'Electricidad', a: 2, due: -8 },
      { el: 'Caja VAV-2 · Planta 5', title: 'Regular el caudal de la VAV-2', status: 'p2', category: 'Climatización', a: 1, due: 6 },
      { el: 'UMA-01', title: 'Verificar anclajes de la UMA-01', status: 'done', category: 'Climatización', a: 1, due: -5 },
      { el: 'Enfriadora EF-01', title: 'Probar el arranque de la enfriadora EF-01', status: 'p3', category: 'Climatización', a: 1, due: 14 },
    ];
    for (const [i, t] of examples.entries()) {
      const e = data.elements.find((x) => x.name === t.el);
      const [X, Y] = data.centerOf(e);
      const { sheet, m: [ax, bx, ay, by] } = sheets.find((s) => s.storey === e.storey);
      const task = await createTask(project, {
        title: t.title, status: t.status, category: t.category, assigneeId: members[t.a].id, location: e.storey,
        startDate: day(t.due - 7), dueDate: day(t.due), sheetId: sheet.id, x: ax * X + bx, y: ay * Y + by,
      }, 'Laura Gómez');
      // Fechas repartidas en las últimas semanas, para que el ejemplo tenga una curva de avance realista
      task.createdAt = Date.now() - 86400000 * (40 - i * 4);
      task.activity[0].at = task.createdAt;
      if (!statusOf(t.status).open) task.completedAt = task.createdAt + 86400000 * 6;
      if (t.status === 'p1') task.comments.push({ id: uid(), by: 'Laura Gómez', at: Date.now() - 3600000, text: 'Por favor, revisar antes del viernes.' });
      await db.put('tasks', task);
    }
    return project;
  } catch (err) {
    await deleteProject(pid).catch(() => {});
    throw err;
  }
}
