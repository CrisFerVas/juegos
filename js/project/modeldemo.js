// «Proyecto de prueba 3D» (nº 240): el edificio de ejemplo, una planta por piso sacada del propio modelo y varias tareas creadas en el 3D que
// también se ven en los planos. Todo se genera en el dispositivo, sin descargar nada.
import { db, uid, saveFile, deleteProject, createProject, createTask } from '../core/db.js';
import { userName, MEMBER_COLORS } from '../core/ui.js';
import { fileToSheets } from '../media/media.js';
import { loadPdfLib } from '../plans/exportplan.js';
import { planSpot } from '../models3d/modelplans.js';

const FOLDER = 'Plantas del modelo 3D';

/** Crea el proyecto. `onProgress(texto, 0-1)`. Si algo falla no deja un proyecto a medias. */
export async function createModelDemo(addModel, onProgress = () => {}) {
  onProgress('Generando el edificio', 0.02);
  const [{ buildingIfc, buildingData }, { buildingPlansPdf, PLAN_SCALE }, PDFLib] = await Promise.all([
    import('../models3d/samplebuilding.js'), import('../models3d/sampleplans.js'), loadPdfLib(),
  ]);
  const project = await createProject({ name: 'Torre Mirador (prueba 3D)', code: 'T3D', address: 'Edificio de ejemplo', client: 'PlanMark' });
  const pid = project.id;
  try {
    const members = [];
    for (const [i, [name, role]] of [['Laura Gómez', 'Jefa de obra'], ['Carlos Ruiz', 'Climatización'], ['Marta Díaz', 'Electricista']].entries()) {
      members.push(await db.put('members', { id: uid(), projectId: pid, name, role, company: 'Constructora (ejemplo)', email: '', phone: '', color: MEMBER_COLORS[i], createdAt: Date.now() }));
    }
    const data = buildingData();
    const model = await addModel(pid, buildingIfc(data.elements)); // al escribir el IFC, cada elemento guarda su número (`line`)
    onProgress('Dibujando los planos', 0.08);
    const { blob, plans } = await buildingPlansPdf(PDFLib, data);
    const file = new File([blob], 'Torre Mirador - plantas.pdf', { type: 'application/pdf' });
    const pdfFileId = await saveFile(pid, file, file.name);
    await db.put('folders', { id: uid(), projectId: pid, path: FOLDER, createdAt: Date.now() });
    const { sheets: pages } = await fileToSheets(file, (i, total) => onProgress(`Plano ${i} de ${total}`, 0.1 + (0.85 * (i - 1)) / total));
    const sheets = [];
    for (const [i, p] of pages.entries()) {
      const { name, ...from } = plans[i];
      sheets.push(await db.put('sheets', {
        id: uid(), projectId: pid, name, folder: FOLDER, version: 1, fileId: await saveFile(pid, p.blob, name), thumbId: await saveFile(pid, p.thumb, `${name} (miniatura)`),
        width: p.width, height: p.height, pdfFileId, pdfPage: p.pdfPage, pageWidthMm: p.pageWidthMm, fromModel: { modelId: model.id, ...from },
        uploadedAt: Date.now(), uploadedBy: userName(), createdAt: Date.now(),
      }));
    }
    const fresh = await db.get('projects', pid);
    await db.put('projects', { ...fresh, sample: 'torre3d', planScale: { n: PLAN_SCALE, sheetId: sheets[0].id, sheetName: sheets[0].name, by: 'PlanMark', at: Date.now() } });
    onProgress('Creando las tareas', 0.97);
    const examples = [
      { el: 'Caja VAV-3 · Planta 3', title: 'Falta soporte en la caja VAV-3', status: 'p1', category: 'Climatización', a: 1 },
      { el: 'Conducto principal de retorno · Planta 3', title: 'Aislar el ducto de retorno', status: 'p2', category: 'Climatización', a: 1 },
      { el: 'Desagüe de condensados (interferencia con viga)', title: 'El desagüe de condensados atraviesa la viga', status: 'p1', category: 'Fontanería', a: 0 },
      { el: 'Cuadro secundario de planta · Planta 1', title: 'Rotular el tablero del piso', status: 'p3', category: 'Electricidad', a: 2 },
      { el: 'UMA-01', title: 'Verificar anclajes de la UMA-01', status: 'done', category: 'Climatización', a: 1 },
    ];
    for (const t of examples) {
      const e = data.elements.find((x) => x.name === t.el);
      const modelPin = { site: data.centerOf(e), el: e.line, name: e.name };
      await createTask(project, {
        title: t.title, status: t.status, category: t.category, assigneeId: members[t.a].id, location: e.storey, modelId: model.id, modelPin,
        ...planSpot(sheets, model.id, modelPin, e.storey),
      }, 'Laura Gómez');
    }
    return { project, model };
  } catch (err) {
    await deleteProject(pid).catch(() => {});
    throw err;
  }
}
