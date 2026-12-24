// Proyecto pequeño para las pruebas (2 planos de imagen y 10 tareas). Era el ejemplo de la app hasta la v247 (nº 242); se crea dentro de la página.
import { db, uid, saveFile, createProject, createTask, statusOf } from '/js/core/db.js';
import { MEMBER_COLORS } from '/js/core/ui.js';

/** Genera un plano de planta de ejemplo para el proyecto demo. */
const canvasToBlob = (canvas, type) => new Promise((r) => canvas.toBlob(r, type, 0.85));

export async function demoFloorPlan(variant = 0) {
  const W = 2400, H = 1600;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);

  // Rejilla de ejes
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.font = '28px sans-serif';
  ctx.fillStyle = '#94a3b8';
  const cols = ['A', 'B', 'C', 'D', 'E', 'F'];
  cols.forEach((l, i) => {
    const x = 200 + i * 400;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(x, 80);
    ctx.lineTo(x, H - 180);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x, 60, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillText(l, x - 9, 70);
  });
  for (let j = 0; j < 4; j++) {
    const y = 200 + j * 400;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(80, y);
    ctx.lineTo(W - 80, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(55, y, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillText(String(j + 1), 46, y + 10);
  }

  // Muros exteriores
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 18;
  ctx.strokeRect(200, 200, 2000, 1200);

  // Tabiques interiores
  ctx.lineWidth = 9;
  const walls = variant === 0
    ? [[1000, 200, 1000, 900], [200, 900, 1500, 900], [1500, 600, 1500, 1400], [1500, 600, 2200, 600], [600, 900, 600, 1400], [1800, 600, 1800, 1000]]
    : [[800, 200, 800, 1400], [800, 700, 2200, 700], [1500, 200, 1500, 700], [1400, 700, 1400, 1400], [1800, 700, 1800, 1400]];
  walls.forEach(([x1, y1, x2, y2]) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  });

  // Puertas (huecos + arco)
  ctx.lineWidth = 3;
  const doors = variant === 0 ? [[800, 900], [1250, 900], [1500, 1150], [1650, 600], [400, 900]] : [[800, 1000], [1100, 700], [1600, 700], [1400, 1000], [2000, 700]];
  doors.forEach(([x, y]) => {
    ctx.fillStyle = '#fff';
    ctx.fillRect(x - 45, y - 12, 90, 24);
    ctx.beginPath();
    ctx.arc(x - 45, y, 90, -Math.PI / 2, 0);
    ctx.strokeStyle = '#64748b';
    ctx.stroke();
  });

  // Nombres de estancias
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 40px sans-serif';
  const rooms = variant === 0
    ? [['SALA DE REUNIONES', 600, 550], ['OFICINA ABIERTA', 1600, 400], ['ASEOS', 1650, 800], ['ALMACÉN', 400, 1150], ['RECEPCIÓN', 1050, 1150], ['CUARTO TÉCNICO', 1850, 1000]]
    : [['VIVIENDA A', 500, 800], ['SALÓN', 1150, 450], ['COCINA', 1850, 450], ['DORMITORIO 1', 1100, 1050], ['BAÑO', 1600, 1050], ['DORMITORIO 2', 2000, 1050]];
  rooms.forEach(([t, x, y]) => {
    const w = ctx.measureText(t).width;
    ctx.fillText(t, x - w / 2, y);
  });

  // Cajetín
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 4;
  ctx.strokeRect(1500, 1440, 860, 130);
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText(variant === 0 ? 'A-101  PLANTA BAJA' : 'A-102  PLANTA PRIMERA', 1530, 1495);
  ctx.font = '26px sans-serif';
  ctx.fillText('Escala 1:100  ·  Proyecto de ejemplo PlanMark', 1530, 1545);

  const blob = await canvasToBlob(c, 'image/png');
  const small = document.createElement('canvas');
  small.width = 480;
  small.height = 320;
  small.getContext('2d').drawImage(c, 0, 0, 480, 320);
  const thumb = await canvasToBlob(small, 'image/jpeg');
  return { blob, thumb, width: W, height: H };
}

export async function seedDemo() {
  const project = await createProject({
    name: 'Oficinas Centro Norte',
    code: 'OCN-26',
    address: 'Av. de la Construcción 123',
    client: 'Inmobiliaria Ejemplo S.A.',
  });
  const pid = project.id;

  const people = [
    ['Laura Gómez', 'Jefa de obra', 'Constructora Principal'],
    ['Carlos Ruiz', 'Encargado', 'Constructora Principal'],
    ['Marta Díaz', 'Electricista', 'Instalaciones Voltio'],
    ['Javier López', 'Fontanero', 'Hidro Servicios'],
    ['Ana Torres', 'Arquitecta', 'Estudio Torres'],
  ];
  const members = [];
  for (const [i, [name, role, company]] of people.entries()) {
    const m = {
      id: uid(), projectId: pid, name, role, company,
      email: name.toLowerCase().split(' ')[0] + '@ejemplo.com', phone: '',
      color: MEMBER_COLORS[i % MEMBER_COLORS.length], createdAt: Date.now(),
    };
    await db.put('members', m);
    members.push(m);
  }

  const sheets = [];
  for (const [i, name] of ['A-101 Planta baja', 'A-102 Planta primera'].entries()) {
    const plan = await demoFloorPlan(i);
    const sheet = {
      id: uid(), projectId: pid, name, folder: 'Arquitectura', version: 1,
      fileId: await saveFile(pid, plan.blob, name), thumbId: await saveFile(pid, plan.thumb, name + ' (miniatura)'),
      width: plan.width, height: plan.height, createdAt: Date.now(),
    };
    await db.put('sheets', sheet);
    sheets.push(sheet);
  }

  const d = (offset) => {
    const x = new Date();
    x.setDate(x.getDate() + offset);
    return x.toISOString().slice(0, 10);
  };
  const demoTasks = [
    { title: 'Revisar fisura en muro de sala de reuniones', status: 'p1', category: 'Albañilería', a: 1, due: -2, s: 0, x: 0.18, y: 0.3, loc: 'Sala de reuniones' },
    { title: 'Instalar cuadro eléctrico secundario', status: 'p2', category: 'Electricidad', a: 2, due: 3, s: 0, x: 0.78, y: 0.6, loc: 'Cuarto técnico' },
    { title: 'Fuga en lavabo de aseos', status: 'p1', category: 'Fontanería', a: 3, due: 1, s: 0, x: 0.69, y: 0.47, loc: 'Aseos' },
    { title: 'Pintar recepción (2 manos)', status: 'p3', category: 'Pintura', a: 1, due: 10, s: 0, x: 0.44, y: 0.72, loc: 'Recepción' },
    { title: 'Colocar señalización de evacuación', status: 'done', category: 'Seguridad', a: 0, due: -5, s: 0, x: 0.5, y: 0.2, loc: 'Oficina abierta' },
    { title: 'Remates de carpintería en puerta de almacén', status: 'verified', category: 'Carpintería', a: 1, due: -8, s: 0, x: 0.15, y: 0.62, loc: 'Almacén' },
    { title: 'Replanteo de tabiquería de dormitorios', status: 'p2', category: 'Albañilería', a: 1, due: 5, s: 1, x: 0.5, y: 0.7, loc: 'Dormitorio 1' },
    { title: 'Prueba de estanqueidad en baño', status: 'p2', category: 'Fontanería', a: 3, due: -1, s: 1, x: 0.66, y: 0.66, loc: 'Baño' },
    { title: 'Validar acabados de cocina con cliente', status: 'p3', category: 'Acabados', a: 4, due: 14, s: 1, x: 0.8, y: 0.3, loc: 'Cocina' },
    { title: 'Solicitar certificado de instalación eléctrica', status: 'p2', category: 'Electricidad', a: 2, due: 7, s: -1, loc: '' },
  ];
  // Fechas repartidas en las últimas semanas, para que el ejemplo tenga una curva de avance realista
  for (const [idx, t] of demoTasks.entries()) {
    const task = await createTask(project, {
      title: t.title, status: t.status, category: t.category, assigneeId: members[t.a].id,
      dueDate: d(t.due), startDate: d(t.due - 7), location: t.loc,
      sheetId: t.s >= 0 ? sheets[t.s].id : '', x: t.s >= 0 ? t.x : null, y: t.s >= 0 ? t.y : null,
      checklist: t.status === 'p1'
        ? [{ id: uid(), text: 'Inspección visual', done: true }, { id: uid(), text: 'Fotografiar estado actual', done: false }, { id: uid(), text: 'Aprobar solución', done: false }]
        : [],
    }, 'Laura Gómez');
    task.createdAt = Date.now() - 86400000 * (40 - idx * 4);
    if (task.activity?.[0]) task.activity[0].at = task.createdAt;
    if (!statusOf(t.status).open) task.completedAt = task.createdAt + 86400000 * (t.status === 'verified' ? 6 : 12);
    await db.put('tasks', task);
    if (t.status === 'p1') {
      task.comments.push({ id: uid(), by: 'Laura Gómez', at: Date.now() - 3600000, text: 'Por favor, revisar antes del viernes.' });
      await db.put('tasks', task);
    }
  }
  return project;
}
