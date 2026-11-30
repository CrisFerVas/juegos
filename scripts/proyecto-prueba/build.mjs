// Proyecto de prueba (nº 114): crea dentro de la app, con sus propias funciones, 3 proyectos ficticios (el principal con
// 20 personas, 120 tareas de todos los estados, 10 planos PDF en 5 carpetas, anotaciones y mediciones de todos los tipos,
// fotos, vídeos, enlaces, adjuntos, partes, plantilla propia, modelos 3D y papelera) y descarga la copia .zip de la app.
// Uso: node scripts/proyecto-prueba/pdfs.mjs && node scripts/proyecto-prueba/build.mjs && python3 scripts/proyecto-prueba/sinprefs.py
// El resultado (scripts/proyecto-prueba/out/PlanMark-proyecto-de-prueba.zip) se carga en ⚙ › Copia de seguridad › Restaurar.
import fs from 'node:fs';
import path from 'node:path';
import { serveApp, launch, newPhone, openApp } from '../../tests/e2e/helpers.mjs';

const OUT = process.argv[2] || new URL('./out', import.meta.url).pathname;
const pdfs = Object.fromEntries(fs.readdirSync(`${OUT}/pdf`).map((n) => [n, fs.readFileSync(`${OUT}/pdf/${n}`).toString('base64')]));

const server = await serveApp();
const browser = await launch();
const { page, context, errors } = await newPhone(browser);
page.on('console', (m) => m.type() === 'error' && console.log('consola:', m.text()));
await openApp(page, server.url);

const summary = await page.evaluate(async (pdfs) => {
  const { db, uid, saveFile, createProject, createTask, statusOf } = await import('/js/db.js');
  const { fileToSheets, demoFloorPlan } = await import('/js/media.js');
  const { BUILTIN_TEMPLATES, createForm } = await import('/js/forms.js');
  const { houseIfc, houseGlb } = await import('/js/samplehouse.js');
  const { MEMBER_COLORS } = await import('/js/ui.js');

  // ---------- Utilidades ----------
  let seed = 20261130;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const DAY = 86400000, NOW = Date.now();
  const iso = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const b64file = (b64, name, type) => new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type });
  const canvasBlob = (c, type = 'image/jpeg', q = 0.82) => new Promise((r) => c.toBlob(r, type, q));

  /** Foto de obra ficticia (dibujo de un muro, ducto o tablero con rótulo y fecha). */
  async function photo(label, kind = 0, when = NOW) {
    const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 1200 });
    const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, 1200);
    sky.addColorStop(0, ['#9fb8cf', '#c9b79c', '#a7b4a2', '#b9a6c4'][kind % 4]);
    sky.addColorStop(1, '#55595e');
    g.fillStyle = sky; g.fillRect(0, 0, 1600, 1200);
    g.fillStyle = '#8b8f94'; g.fillRect(0, 760, 1600, 440); // suelo
    for (let i = 0; i < 9; i++) { g.fillStyle = `hsl(${30 + kind * 40}, ${15 + i}%, ${55 + (i % 3) * 6}%)`; g.fillRect(80 + i * 165, 220 + (i % 2) * 30, 150, 540); }
    g.strokeStyle = '#2b2f33'; g.lineWidth = 6;
    if (kind % 3 === 0) { g.fillStyle = '#c0c6cc'; g.fillRect(200, 300, 1200, 120); g.strokeRect(200, 300, 1200, 120); } // ducto
    if (kind % 3 === 1) { g.fillStyle = '#e3e6e8'; g.fillRect(620, 330, 360, 420); g.strokeRect(620, 330, 360, 420); } // tablero
    if (kind % 3 === 2) { g.beginPath(); g.moveTo(300, 260); g.lineTo(620, 520); g.lineTo(820, 380); g.stroke(); } // fisura
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, 1080, 1600, 120);
    g.fillStyle = '#fff'; g.font = 'bold 54px sans-serif'; g.fillText(label, 40, 1150);
    g.font = '34px sans-serif'; g.fillText(new Date(when).toLocaleString('es-PE'), 40, 1060);
    return new File([await canvasBlob(c)], `foto-${label.replace(/\W+/g, '-').toLowerCase()}.jpg`, { type: 'image/jpeg' });
  }
  /** Vídeo corto (WebM) grabado de un lienzo animado. */
  async function video(label, secs = 3) {
    const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
    const g = c.getContext('2d');
    const rec = new MediaRecorder(c.captureStream(24), { mimeType: 'video/webm' });
    const chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.start();
    const t0 = performance.now();
    await new Promise((done) => {
      const draw = () => {
        const t = (performance.now() - t0) / 1000;
        g.fillStyle = '#3a4350'; g.fillRect(0, 0, 640, 360);
        g.fillStyle = '#c0c6cc'; g.fillRect(40 + t * 60, 120, 260, 90);
        g.fillStyle = '#fff'; g.font = 'bold 26px sans-serif'; g.fillText(label, 24, 330);
        g.fillText(`${t.toFixed(1)} s`, 540, 40);
        if (t < secs) requestAnimationFrame(draw); else done();
      };
      draw();
    });
    rec.stop();
    await new Promise((r) => (rec.onstop = r));
    return new File(chunks, `video-${label.replace(/\W+/g, '-').toLowerCase()}.webm`, { type: 'video/webm' });
  }
  async function signature(name) {
    const c = Object.assign(document.createElement('canvas'), { width: 600, height: 220 });
    const g = c.getContext('2d');
    g.strokeStyle = '#0b1f4d'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.moveTo(40, 150);
    for (let x = 40; x < 540; x += 18) g.lineTo(x, 110 + Math.sin(x / 23 + name.length) * 45 + rnd() * 20);
    g.stroke();
    return canvasBlob(c, 'image/png');
  }

  // ---------- Proyecto principal ----------
  const project = await createProject({
    name: 'Torre Empresarial Miraflores (PRUEBA)', code: 'TEM-26', client: 'Inversiones Pacífico S.A.C.',
    address: 'Av. José Pardo 845, Miraflores, Lima',
    categories: ['General', 'Arquitectura', 'Estructuras', 'Albañilería', 'Climatización', 'Electricidad', 'Sanitarias', 'Acabados', 'Carpintería', 'Seguridad'],
  });
  project.createdAt = NOW - 90 * DAY;
  await db.put('projects', project);
  const pid = project.id;

  // 20 colaboradores
  const PEOPLE = [
    ['Rosa Quispe Mamani', 'Jefa de proyecto', 'Constructora Andina'], ['Luis Huamán Torres', 'Residente de obra', 'Constructora Andina'],
    ['Carmen Rojas Salazar', 'Ingeniera de calidad', 'Constructora Andina'], ['Jorge Mendoza Paredes', 'Prevencionista (SSOMA)', 'Constructora Andina'],
    ['Patricia Flores Vega', 'Arquitecta', 'Estudio Flores & Asoc.'], ['Miguel Castillo Ríos', 'Ingeniero estructural', 'Calculistas del Sur'],
    ['Ana Gutiérrez León', 'Ingeniera mecánica (HVAC)', 'Climatec Perú'], ['Diego Ramírez Soto', 'Técnico HVAC', 'Climatec Perú'],
    ['Sofía Chávez Medina', 'Ingeniera electricista', 'Voltio Instalaciones'], ['Pedro Vargas Cruz', 'Electricista', 'Voltio Instalaciones'],
    ['Lucía Herrera Campos', 'Ingeniera sanitaria', 'Hidro Servicios'], ['Raúl Sánchez Díaz', 'Gasfitero', 'Hidro Servicios'],
    ['Elena Morales Ruiz', 'Supervisora del cliente', 'Inversiones Pacífico'], ['Andrés Paredes Lima', 'Maestro de obra', 'Constructora Andina'],
    ['Valeria Núñez Ortiz', 'Asistente técnica', 'Constructora Andina'], ['Fernando Aguilar Ponce', 'Carpintero', 'Carpintería Ponce'],
    ['Gabriela Ríos Calderón', 'Pintora', 'Acabados Lima'], ['Hugo Espinoza Rivera', 'Operador de equipos', 'Alquileres Rímac'],
    ['Daniela Cárdenas Vela', 'Topógrafa', 'GeoMedición'], ['Óscar Villanueva Ramos', 'Almacenero', 'Constructora Andina'],
  ];
  const members = [];
  for (const [i, [name, role, company]] of PEOPLE.entries()) {
    const first = name.split(' ')[0].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const last = name.split(' ')[1].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const m = { id: uid(), projectId: pid, name, role, company, email: `${first}.${last}@ejemplo.pe`, phone: `+51 9${String(10000000 + i * 4711357).slice(0, 8)}`,
      color: MEMBER_COLORS[i % MEMBER_COLORS.length], createdAt: NOW - 88 * DAY };
    await db.put('members', m);
    members.push(m);
  }
  const byRole = (re) => members.filter((m) => re.test(m.role));

  // ---------- Planos: 10 en 5 carpetas (+1 en la papelera) ----------
  const FOLDERS = ['Arquitectura', 'Estructuras', 'Climatización', 'Climatización/Detalles', 'Eléctricas', 'Sanitarias'];
  for (const p of FOLDERS) await db.put('folders', { id: uid(), projectId: pid, path: p, createdAt: NOW - 85 * DAY });
  const upload = async (fileName, folder, { name, doc = false, when = NOW - 80 * DAY } = {}) => {
    const file = b64file(pdfs[fileName], fileName, 'application/pdf');
    const { pdf, sheets } = await fileToSheets(file);
    const pdfFileId = await saveFile(pid, pdf, fileName);
    const d = doc ? { docId: uid(), docName: name } : null;
    const out = [];
    for (const p of sheets) {
      const sname = doc ? `${name} – hoja ${p.pdfPage}` : name;
      const s = {
        id: uid(), projectId: pid, name: sname, folder, version: 1,
        fileId: await saveFile(pid, p.blob, sname), thumbId: await saveFile(pid, p.thumb, `${sname} (miniatura)`),
        width: p.width, height: p.height, pdfFileId, pdfPage: p.pdfPage || null, pageWidthMm: p.pageWidthMm || null,
        ...(d ? { ...d, docPage: p.pdfPage } : {}), uploadedAt: when, uploadedBy: 'Patricia Flores Vega', createdAt: when,
      };
      await db.put('sheets', s);
      out.push(s);
    }
    return out;
  };
  const calibrate = async (s) => {
    s.calibration = { method: 'scale', scale: 100, metersPerWidth: (s.pageWidthMm * 100) / 1000, by: 'Daniela Cárdenas Vela', at: NOW - 70 * DAY };
    await db.put('sheets', s);
  };
  const [A101] = await upload('A-101 Planta sotano.pdf', 'Arquitectura', { name: 'A-101 Planta sótano' });
  const [A102] = await upload('A-102 Planta baja.pdf', 'Arquitectura', { name: 'A-102 Planta baja' });
  const [A103] = await upload('A-103 Planta tipica rev A.pdf', 'Arquitectura', { name: 'A-103 Planta típica', when: NOW - 80 * DAY });
  // A-103: revisión B como versión 2 (para comparar versiones)
  {
    const { pdf, sheets: [p] } = await fileToSheets(b64file(pdfs['A-103 Planta tipica rev B.pdf'], 'A-103 Planta tipica rev B.pdf', 'application/pdf'));
    const pick = ({ version, fileId, thumbId, pdfFileId, pdfPage, pageWidthMm, width, height, uploadedAt, uploadedBy }) => ({ version, fileId, thumbId, pdfFileId, pdfPage, pageWidthMm, width, height, uploadedAt, uploadedBy });
    A103.versions = [pick(A103)];
    Object.assign(A103, {
      version: 2, fileId: await saveFile(pid, p.blob, 'A-103 rev B'), thumbId: await saveFile(pid, p.thumb, 'A-103 rev B (miniatura)'),
      pdfFileId: await saveFile(pid, pdf, 'A-103 Planta tipica rev B.pdf'), pdfPage: 1, pageWidthMm: p.pageWidthMm, width: p.width, height: p.height,
      uploadedAt: NOW - 20 * DAY, uploadedBy: 'Patricia Flores Vega',
    });
    await db.put('sheets', A103);
  }
  const [E201] = await upload('E-201 Cimentacion.pdf', 'Estructuras', { name: 'E-201 Cimentación' });
  const [E202] = await upload('E-202 Losa nivel 1 (girado).pdf', 'Estructuras', { name: 'E-202 Losa nivel 1 (página girada)' });
  const [M301] = await upload('M-301 Ventilacion sotano.pdf', 'Climatización', { name: 'M-301 Ventilación sótano' });
  const [M302a, M302b] = await upload('M-302 Climatizacion planta tipica (2 hojas).pdf', 'Climatización/Detalles', { name: 'M-302 Climatización planta típica', doc: true });
  const [IE401] = await upload('IE-401 Alumbrado y tomacorrientes.pdf', 'Eléctricas', { name: 'IE-401 Alumbrado y tomacorrientes' });
  const [IS501] = await upload('IS-501 Agua fria y caliente.pdf', 'Sanitarias', { name: 'IS-501 Agua fría y caliente' });
  const [A104] = await upload('A-104 Azotea (anulado).pdf', 'Arquitectura', { name: 'A-104 Azotea (anulado)' });
  await db.put('sheets', { ...A104, trashedAt: NOW - 3 * DAY, trashedBy: 'Patricia Flores Vega' });
  await calibrate(A102);
  await calibrate(M301);
  const SHEETS = [A101, A102, A103, E201, E202, M301, M302a, M302b, IE401, IS501];

  // ---------- Tareas (120 + 2 en la papelera) ----------
  const ROOMS = ['Recepción', 'Sala de reuniones', 'Oficina gerencia', 'Oficina abierta', 'Archivo', 'SS.HH. varones', 'SS.HH. damas', 'Cuarto técnico', 'Sala de máquinas', 'Estacionamiento E-04', 'Escalera de evacuación', 'Hall de ascensores'];
  const ROOM_XY = { 'Recepción': [0.18, 0.55], 'Sala de reuniones': [0.38, 0.72], 'Oficina gerencia': [0.55, 0.72], 'Oficina abierta': [0.38, 0.55], 'Archivo': [0.55, 0.55], 'SS.HH. varones': [0.23, 0.38], 'SS.HH. damas': [0.5, 0.38], 'Cuarto técnico': [0.7, 0.66], 'Sala de máquinas': [0.7, 0.42], 'Estacionamiento E-04': [0.3, 0.68], 'Escalera de evacuación': [0.62, 0.48], 'Hall de ascensores': [0.45, 0.47] };
  const WORK = {
    Arquitectura: ['Corregir vano de puerta según plano', 'Verificar altura de falso cielo', 'Replantear tabique de drywall', 'Revisar detalle de baranda', 'Ajustar cota de nivel de piso terminado'],
    Estructuras: ['Revisar fisura en viga', 'Verificar recubrimiento de acero', 'Curado de losa pendiente', 'Resane de cangrejeras en columna', 'Prueba de resistencia de probetas'],
    Albañilería: ['Picado y tarrajeo de muro', 'Nivelar contrapiso', 'Sellar pase en muro', 'Asentado de ladrillo pendiente'],
    Climatización: ['Instalar difusor D-1', 'Sellar junta de ducto 600x300', 'Balancear caudal de UMA-01', 'Fijar soporte antivibratorio de VEX-02', 'Aislar tubería de refrigerante', 'Prueba de hermeticidad de ductos'],
    Electricidad: ['Cablear circuito C-1 de alumbrado', 'Rotular tablero TG-1', 'Instalar luminaria de emergencia', 'Medir resistencia de puesta a tierra', 'Corregir tomacorriente sin línea a tierra'],
    Sanitarias: ['Prueba hidráulica de agua fría', 'Instalar terma T-01', 'Corregir pendiente de desagüe', 'Sellar fuga en llave de paso', 'Colocar registro roscado'],
    Acabados: ['Segunda mano de pintura', 'Fragua de porcelanato', 'Instalar zócalo', 'Retocar empaste en esquinas'],
    Carpintería: ['Instalar puerta contraplacada', 'Ajustar bisagras de mueble bajo', 'Colocar tapajuntas'],
    Seguridad: ['Señalizar zona de trabajo en altura', 'Colocar barandas en vacío de escalera', 'Reponer extintor PQS', 'Retirar desmonte de la vía de evacuación'],
    General: ['Limpieza final de ambiente', 'Coordinar visita del cliente', 'Actualizar planos as-built'],
  };
  const SHEET_CATS = new Map([[A101, ['Arquitectura', 'Seguridad', 'General']], [A102, ['Arquitectura', 'Albañilería', 'Acabados', 'Carpintería']], [A103, ['Arquitectura', 'Acabados', 'Carpintería']],
    [E201, ['Estructuras']], [E202, ['Estructuras', 'Albañilería']], [M301, ['Climatización']], [M302a, ['Climatización']], [M302b, ['Climatización']], [IE401, ['Electricidad']], [IS501, ['Sanitarias']]]);
  const ROLE_FOR = { Arquitectura: /Arquitecta|Asistente|Residente/, Estructuras: /estructural|Topógrafa|Residente/, Albañilería: /Maestro|Residente/, Climatización: /HVAC/, Electricidad: /electric/i, Sanitarias: /sanitaria|Gasfitero/, Acabados: /Pintora|Maestro/, Carpintería: /Carpintero/, Seguridad: /Prevencionista|Operador|Almacenero/, General: /Jefa|Residente|Supervisora|Asistente|calidad/ };
  const TAGS = ['urgente', 'cliente', 'observación', 'RFI', 'garantía', 'punch list'];
  const COMMENTS = ['Se revisó en campo, falta material.', 'Adjunto fotos del avance.', 'Pendiente confirmación del proyectista.', 'Listo para inspección.', 'El cliente pidió cambiar el acabado.', 'Se reprogramó para la próxima semana.', 'Conforme, se levantó la observación.', 'Ojo con la interferencia con el ducto.'];
  const STATUS_W = [['p1', 0.2], ['p2', 0.24], ['p3', 0.14], ['done', 0.26], ['verified', 0.16]];
  const pickStatus = (age) => {
    // Las tareas antiguas tienen más probabilidad de estar cerradas (curva de avance realista)
    const bias = Math.min(1, age / (75 * DAY));
    let r = rnd() * (1 + bias * 0.6) - bias * 0.25;
    for (const [s, w] of STATUS_W) { if ((r -= w) <= 0) return s; }
    return 'verified';
  };
  const taskPhotos = [];
  const tasks = [];
  let photoCount = 0, videoCount = 0;
  for (let i = 0; i < 122; i++) {
    const onSheet = i % 9 !== 8; // algunas tareas sin plano
    const sheet = onSheet ? SHEETS[i % SHEETS.length] : null;
    const cat = sheet ? pick(SHEET_CATS.get(sheet)) : pick(['General', 'Seguridad', 'Arquitectura']);
    const room = pick(ROOMS);
    const people = members.filter((m) => ROLE_FOR[cat].test(m.role));
    const assignee = i % 37 === 5 ? null : pick(people.length ? people : members);
    const created = NOW - int(1, 84) * DAY - int(0, 8) * 3600000;
    const status = pickStatus(NOW - created);
    const open = statusOf(status).open;
    const due = created + int(4, 35) * DAY;
    const [rx, ry] = ROOM_XY[room];
    const author = pick([members[0], members[1], members[2], members[12], members[4]]);
    const t = await createTask(project, {
      title: `${pick(WORK[cat])}${rnd() < 0.6 ? ` · ${room}` : ''}`,
      status, category: cat, assigneeId: assignee?.id || '', location: room,
      startDate: iso(created + int(0, 3) * DAY), dueDate: rnd() < 0.08 ? '' : iso(open ? Math.max(created + 3 * DAY, NOW + int(-14, 30) * DAY) : due),
      description: rnd() < 0.7 ? `${pick(['Según observación de supervisión', 'Detectado en recorrido de obra', 'Pedido por el cliente', 'Indicado en reunión semanal'])}. ${pick(['Ver plano adjunto.', 'Coordinar con la especialidad.', 'Prioridad para la entrega parcial.', 'Dejar registro fotográfico.'])}` : '',
      tags: rnd() < 0.4 ? [pick(TAGS), ...(rnd() < 0.3 ? [pick(TAGS)] : [])].filter((v, k, a) => a.indexOf(v) === k) : [],
      sheetId: sheet?.id || '', x: sheet ? Math.min(0.92, Math.max(0.08, rx + (rnd() - 0.5) * 0.12)) : null, y: sheet ? Math.min(0.9, Math.max(0.1, ry + (rnd() - 0.5) * 0.12)) : null,
      checklist: rnd() < 0.4 ? ['Revisar en campo', 'Ejecutar corrección', 'Registrar fotos', 'Firmar conformidad'].slice(0, int(2, 4)).map((text, k) => ({ id: uid(), text, done: !open || (k === 0 && rnd() < 0.7) })) : [],
    }, author.name);
    t.createdById = 'local';
    t.createdAt = created;
    t.activity = [{ at: created, by: author.name, text: 'Tarea creada' }];
    if (assignee) t.activity.push({ at: created + 3600000, by: author.name, text: `Asignada a ${assignee.name}` });
    if (!open) {
      t.completedAt = Math.min(NOW - 3600000, created + int(2, Math.max(3, Math.round((NOW - created) / DAY))) * DAY);
      t.activity.push({ at: t.completedAt, by: assignee?.name || author.name, text: `Estado: ${statusOf(status).label}` });
    }
    const nc = rnd() < 0.35 ? int(1, 3) : 0;
    for (let k = 0; k < nc; k++) {
      const at = created + Math.round(((k + rnd()) / nc) * (Math.min(NOW, t.completedAt || NOW) - created) * 0.95);
      const by = pick(members).name;
      t.comments.push({ id: uid(), by, at, text: pick(COMMENTS) });
      t.activity.push({ at, by, text: 'Comentario añadido' });
    }
    if (i % 7 === 0) {
      const n = int(1, 2);
      for (let k = 0; k < n; k++) t.photoIds.push(await saveFile(pid, await photo(`${cat} · ${room}`, i + k, created), `foto-tarea-${i}-${k}.jpg`));
      photoCount += n;
    }
    if (i === 14 || i === 63) { t.photoIds.push(await saveFile(pid, await video(`Tarea #${t.number} · ${room}`), `video-tarea-${t.number}.webm`)); videoCount++; }
    t.updatedAt = Math.max(created, t.completedAt || 0, ...t.comments.map((c) => c.at));
    if (i >= 120) Object.assign(t, { trashedAt: NOW - int(1, 5) * DAY, trashedBy: author.name, title: `${t.title} (duplicada)` });
    await db.put('tasks', t);
    tasks.push(t);
  }
  // Algunas tareas que vencen esta semana, para el Panel
  for (const t of tasks.filter((x) => statusOf(x.status).open && !x.trashedAt).slice(0, 6)) { t.dueDate = iso(NOW + int(0, 5) * DAY); await db.put('tasks', t); }

  // ---------- Anotaciones y mediciones (todas las herramientas) ----------
  const mk = async (sheet, m) => db.put('markups', { id: uid(), projectId: pid, sheetId: sheet.id, author: pick(members.slice(0, 7)).name, createdAt: NOW - int(1, 60) * DAY, ...m });
  const C = { red: '#e11d48', orange: '#f97316', yellow: '#facc15', green: '#16a34a', cyan: '#06b6d4', blue: '#2563eb', purple: '#7c3aed', black: '#111827' };
  const wave = (x0, y0, x1, y1, n = 14) => Array.from({ length: n }, (_, k) => [x0 + ((x1 - x0) * k) / (n - 1), y0 + ((y1 - y0) * k) / (n - 1) + Math.sin(k * 1.3) * 0.008]);
  for (const s of [A102, M301]) {
    await mk(s, { type: 'cloud', color: C.red, width: 0.0035, points: [[0.31, 0.62], [0.45, 0.78]] });
    await mk(s, { type: 'text', color: C.red, width: 0, fontSize: 0.014, text: 'Revisar con\nsupervisión', points: [[0.31, 0.59]] });
    await mk(s, { type: 'arrow', color: C.blue, width: 0.003, points: [[0.12, 0.25], [0.21, 0.36]] });
    await mk(s, { type: 'rect', color: C.green, width: 0.003, points: [[0.64, 0.58], [0.78, 0.74]] });
    await mk(s, { type: 'ellipse', color: C.purple, width: 0.003, points: [[0.47, 0.42], [0.56, 0.52]] });
    await mk(s, { type: 'line', color: C.black, width: 0.002, points: [[0.1, 0.86], [0.4, 0.86]] });
    await mk(s, { type: 'pen', color: C.orange, width: 0.003, points: wave(0.6, 0.3, 0.8, 0.34) });
    await mk(s, { type: 'marker', color: C.yellow, width: 0.014, points: [[0.2, 0.45], [0.55, 0.45]] });
    await mk(s, { type: 'polyline', color: C.cyan, width: 0.0035, points: [[0.12, 0.7], [0.2, 0.7], [0.2, 0.78], [0.3, 0.78]] });
    await mk(s, { type: 'zone', color: C.green, width: 0.003, points: [[0.66, 0.36], [0.76, 0.36], [0.78, 0.46], [0.68, 0.48]] });
    // Rotulador recortado (herramienta «Recortar resaltado»)
    await mk(s, { type: 'marker', color: C.orange, width: 0.014, points: [[0.22, 0.52], [0.58, 0.52]], clip: { keep: null, cuts: [[0.33, 0.49, 0.4, 0.55]] } });
    // Mediciones (con la escala 1:100 calibrada)
    await mk(s, { type: 'measure', color: C.red, width: 0.002, fontSize: 0.009, points: [[0.107, 0.205], [0.535, 0.205]] });
    await mk(s, { type: 'path', color: C.blue, width: 0.002, fontSize: 0.009, points: [[0.11, 0.3], [0.33, 0.3], [0.33, 0.48], [0.5, 0.48]] });
    await mk(s, { type: 'area', color: C.green, width: 0.002, fontSize: 0.009, points: [[0.538, 0.53], [0.64, 0.53], [0.64, 0.76], [0.538, 0.76]] });
  }
  await mk(E201, { type: 'cloud', color: C.orange, width: 0.003, points: [[0.1, 0.18], [0.2, 0.3]] });
  await mk(E201, { type: 'text', color: C.orange, width: 0, fontSize: 0.012, text: 'Zapata Z-1: verificar acero', points: [[0.1, 0.16]] });
  await mk(IE401, { type: 'marker', color: C.cyan, width: 0.014, points: [[0.1, 0.45], [0.5, 0.45]] });
  await mk(IE401, { type: 'text', color: C.blue, width: 0, fontSize: 0.012, text: 'Circuito C-1 cambia de ruta', points: [[0.12, 0.42]] });
  await mk(M302a, { type: 'cloud', color: C.purple, width: 0.003, points: [[0.6, 0.6], [0.72, 0.76]] });
  await mk(IS501, { type: 'polyline', color: C.red, width: 0.004, points: [[0.2, 0.25], [0.4, 0.25], [0.4, 0.33]] });

  // ---------- Fotos y vídeos en el plano ----------
  const pinPhotos = async (sheet, x, y, labels, caption, { withVideo = false, trashed = false } = {}) => {
    const ids = [];
    for (const [k, l] of labels.entries()) ids.push(await saveFile(pid, await photo(l, k + labels.length), `foto-${l}.jpg`));
    if (withVideo) ids.push(await saveFile(pid, await video(caption), 'video-recorrido.webm'));
    photoCount += labels.length;
    if (withVideo) videoCount++;
    const doc = { id: uid(), projectId: pid, sheetId: sheet.id, type: 'photo', points: [[x, y]], photoIds: ids, caption, author: pick(members).name, createdAt: NOW - int(1, 40) * DAY,
      ...(trashed ? { trashedAt: NOW - 2 * DAY, trashedBy: 'Luis Huamán Torres' } : {}) };
    await db.put('markups', doc);
    return doc;
  };
  const pin1 = await pinPhotos(A102, 0.38, 0.66, ['Fisura muro sala de reuniones', 'Detalle de fisura'], 'Fisura en muro de sala de reuniones');
  await pinPhotos(A102, 0.7, 0.66, ['Cuarto técnico'], 'Estado del cuarto técnico');
  await pinPhotos(M301, 0.7, 0.42, ['UMA-01 instalada', 'Placa de UMA-01', 'Soportes de UMA-01'], 'Montaje de la UMA-01', { withVideo: true });
  await pinPhotos(M301, 0.4, 0.55, ['Ducto 500x250'], 'Ducto principal colgado');
  await pinPhotos(IE401, 0.82, 0.25, ['Tablero TG-1', 'Rotulado de circuitos'], 'Tablero general');
  await pinPhotos(IS501, 0.82, 0.2, ['Terma T-01'], 'Terma instalada');
  await pinPhotos(E201, 0.2, 0.3, ['Encofrado de zapata'], 'Encofrado (foto repetida)', { trashed: true });
  // Anotaciones sobre una foto
  const fid = pin1.photoIds[0];
  await db.put('markups', { id: uid(), projectId: pid, sheetId: `photo:${fid}`, type: 'ellipse', color: C.red, width: 0.004, points: [[0.18, 0.2], [0.55, 0.48]], author: 'Carmen Rojas Salazar', createdAt: NOW - 10 * DAY });
  await db.put('markups', { id: uid(), projectId: pid, sheetId: `photo:${fid}`, type: 'text', color: C.red, width: 0, fontSize: 0.035, text: 'Fisura de 2 mm', points: [[0.18, 0.16]], author: 'Carmen Rojas Salazar', createdAt: NOW - 10 * DAY });

  // ---------- Modelos 3D ----------
  const ifc = new Blob([houseIfc()], { type: 'application/octet-stream' });
  const model1 = { id: uid(), projectId: pid, name: 'Vivienda de ejemplo', format: 'ifc', fileId: await saveFile(pid, ifc, 'vivienda-ejemplo.ifc'), size: ifc.size, views: [], upZ: false, sample: true, author: 'PlanMark', createdAt: NOW - 30 * DAY, updatedAt: NOW - 30 * DAY };
  const glb = new Blob([houseGlb()], { type: 'model/gltf-binary' });
  const model2 = { id: uid(), projectId: pid, name: 'Vivienda (GLB, como exportación de Navisworks)', format: 'glb', fileId: await saveFile(pid, glb, 'vivienda.glb'), size: glb.size, views: [], upZ: false, author: 'Ana Gutiérrez León', createdAt: NOW - 25 * DAY, updatedAt: NOW - 25 * DAY };
  await db.put('models', model1);
  await db.put('models', model2);

  // ---------- Enlaces y adjuntos en el plano ----------
  const link = (sheet, x, y, target) => db.put('markups', { id: uid(), projectId: pid, sheetId: sheet.id, type: 'link', points: [[x, y]], targetSheetId: target.id, label: target.name, author: 'Patricia Flores Vega', createdAt: NOW - 50 * DAY });
  await link(A102, 0.85, 0.5, M301);
  await link(M301, 0.15, 0.2, A102);
  await link(A103, 0.85, 0.45, M302a);
  await db.put('markups', { id: uid(), projectId: pid, sheetId: IE401.id, type: 'link', points: [[0.6, 0.2]], targetModelId: model1.id, label: model1.name, author: 'Sofía Chávez Medina', createdAt: NOW - 20 * DAY });
  const ficha = await saveFile(pid, b64file(pdfs['Ficha tecnica UMA-01.pdf'], 'Ficha tecnica UMA-01.pdf', 'application/pdf'), 'Ficha técnica UMA-01.pdf');
  const fotoPlaca = await saveFile(pid, await photo('Placa UMA-01', 2), 'placa-uma-01.jpg');
  await db.put('markups', { id: uid(), projectId: pid, sheetId: M301.id, type: 'attach', points: [[0.76, 0.36]], fileIds: [ficha, fotoPlaca], caption: 'Ficha técnica y placa de la UMA-01', author: 'Ana Gutiérrez León', createdAt: NOW - 35 * DAY });
  const ifcAttach = await saveFile(pid, ifc, 'vivienda-adjunta.ifc');
  await db.put('markups', { id: uid(), projectId: pid, sheetId: A101.id, type: 'attach', points: [[0.8, 0.3]], fileIds: [ifcAttach], caption: 'Modelo IFC adjunto (Ver en 3D)', author: 'Patricia Flores Vega', createdAt: NOW - 15 * DAY });

  // ---------- Partes e inspecciones ----------
  const tpl = (id) => BUILTIN_TEMPLATES.find((t) => t.id === id);
  const fieldsOf = (t) => t.sections.flatMap((s) => s.fields);
  const fillForm = async (template, { daysAgo, author, closed, signed, values = {}, nc = false, photos = 0 }) => {
    const form = await createForm(project, template);
    const when = NOW - daysAgo * DAY;
    form.date = iso(when);
    form.createdAt = when;
    form.updatedAt = when;
    form.author = author.name;
    for (const fd of fieldsOf(form.template)) {
      if (values[fd.id] !== undefined) { form.values[fd.id] = values[fd.id]; continue; }
      if (fd.type === 'check') form.values[fd.id] = { result: nc && rnd() < 0.35 ? 'nc' : rnd() < 0.12 ? 'na' : 'ok', note: '' };
      else if (fd.type === 'select') form.values[fd.id] = pick(fd.options);
      else if (fd.type === 'number') form.values[fd.id] = int(8, 26);
      else if (fd.type === 'yesno') form.values[fd.id] = rnd() < 0.15;
      else if (fd.type === 'crew') form.values[fd.id] = [['Constructora Andina', 'Albañilería', 14, 9], ['Climatec Perú', 'HVAC', 5, 8], ['Voltio Instalaciones', 'Electricidad', 4, 8], ['Hidro Servicios', 'Sanitarias', 3, 8]].slice(0, int(2, 4)).map(([company, trade, workers, hours]) => ({ company, trade, workers, hours }));
      else if (fd.type === 'textarea') form.values[fd.id] = pick(['Se continuó con el tarrajeo del piso 3 y el montaje de ductos en el sótano.', 'Llegaron 120 bolsas de cemento y 2 rollos de cable THW 4 mm².', 'Sin incidencias relevantes.', 'Visita del supervisor del cliente a las 10:00.', 'Se observaron pases sin sellar en el piso 2.']);
      else form.values[fd.id] = pick(['Piso 2 · eje B-C', 'Sótano · sala de máquinas', 'Planta baja · recepción', '07:30 – 17:00', 'Constructora Andina']);
    }
    for (let k = 0; k < photos; k++) form.photoIds.push(await saveFile(pid, await photo(`Parte ${form.number} · foto ${k + 1}`, k + daysAgo, when), `parte-${form.number}-${k + 1}.jpg`));
    if (signed) form.signature = { fileId: await saveFile(pid, await signature(author.name), 'firma.png'), name: author.name, at: when + 8 * 3600000 };
    if (closed) Object.assign(form, { status: 'closed', closedAt: when + 9 * 3600000 });
    if (nc) {
      const t = await createTask(project, { title: `No conformidad: pases sin sellar (parte nº ${form.number})`, status: 'p1', category: 'Albañilería', assigneeId: members[13].id, location: 'Piso 2', dueDate: iso(when + 5 * DAY), sheetId: A103.id, x: 0.45, y: 0.5 }, author.name);
      Object.assign(t, { createdById: 'local', createdAt: when + 7200000 });
      await db.put('tasks', t);
      form.linkedTaskIds = [t.id];
    }
    await db.put('forms', form);
    return form;
  };
  const daily = tpl('tpl-parte-diario'), quality = tpl('tpl-inspeccion-calidad'), safety = tpl('tpl-checklist-seguridad');
  for (const [k, d] of [30, 21, 14, 7, 2, 0].entries()) await fillForm(daily, { daysAgo: d, author: members[1], closed: d > 3, signed: d > 3, photos: k % 2 ? 1 : 0 });
  await fillForm(quality, { daysAgo: 18, author: members[2], closed: true, signed: true, photos: 2 });
  await fillForm(quality, { daysAgo: 5, author: members[2], closed: false, signed: false, nc: true, photos: 1 });
  await fillForm(safety, { daysAgo: 12, author: members[3], closed: true, signed: true });
  await fillForm(safety, { daysAgo: 1, author: members[3], closed: false, signed: false, nc: true });
  const custom = {
    id: uid(), projectId: pid, name: 'Recepción de equipos HVAC', kind: 'custom', description: 'Control de llegada de equipos de climatización a obra.', createdAt: NOW - 40 * DAY,
    sections: [
      { title: 'Equipo', fields: [{ id: 'equipo', label: 'Equipo', type: 'text', required: true }, { id: 'proveedor', label: 'Proveedor', type: 'select', options: ['Climatec Perú', 'Frío Andino', 'Otro'] }, { id: 'llegada', label: 'Fecha de llegada', type: 'date' }] },
      { title: 'Revisión', fields: [{ id: 'embalaje', label: 'Embalaje sin daños', type: 'check' }, { id: 'placa', label: 'Placa coincide con lo aprobado', type: 'check' }, { id: 'manuales', label: 'Incluye manuales', type: 'yesno' }, { id: 'obs', label: 'Observaciones', type: 'textarea' }] },
    ],
  };
  await db.put('templates', custom);
  await fillForm(custom, { daysAgo: 26, author: members[6], closed: true, signed: true, photos: 1, values: { equipo: 'UMA-01 (12 000 m3/h)', proveedor: 'Climatec Perú', llegada: iso(NOW - 26 * DAY), manuales: true } });

  // Modelo en la papelera
  await db.put('models', { ...model2, id: uid(), name: 'Vivienda (versión antigua)', trashedAt: NOW - 4 * DAY, trashedBy: 'Ana Gutiérrez León', fileId: await saveFile(pid, glb, 'vivienda-antigua.glb') });

  // ---------- Otros proyectos (para la pantalla de inicio) ----------
  const small = async (data, tasksSpec, withPlan) => {
    const p = await createProject(data);
    p.createdAt = NOW - 60 * DAY;
    await db.put('projects', p);
    let sheet = null;
    if (withPlan) {
      const plan = await demoFloorPlan(0);
      sheet = { id: uid(), projectId: p.id, name: 'A-01 Planta general', folder: 'Arquitectura', version: 1, fileId: await saveFile(p.id, plan.blob, 'A-01'), thumbId: await saveFile(p.id, plan.thumb, 'A-01 (miniatura)'), width: plan.width, height: plan.height, createdAt: NOW - 59 * DAY };
      await db.put('sheets', sheet);
    }
    for (const [k, [title, status]] of tasksSpec.entries()) {
      const t = await createTask(p, { title, status, sheetId: sheet?.id || '', x: sheet ? 0.2 + k * 0.08 : null, y: sheet ? 0.4 + (k % 3) * 0.12 : null, dueDate: iso(NOW + (k - 3) * 4 * DAY) }, 'Rosa Quispe Mamani');
      t.createdById = 'local';
      t.createdAt = NOW - (50 - k * 5) * DAY;
      if (!statusOf(status).open) t.completedAt = t.createdAt + 6 * DAY;
      await db.put('tasks', t);
    }
    return p;
  };
  await small({ name: 'Residencial Los Álamos (PRUEBA · terminado)', code: 'RLA-25', client: 'Familia Álamos', address: 'Calle Los Álamos 120, San Isidro' },
    [['Entrega de llaves', 'verified'], ['Limpieza final', 'done'], ['Pintura de fachada', 'verified'], ['Revisión de instalaciones', 'done'], ['Acta de conformidad', 'verified']], true);
  await small({ name: 'Hospital Regional Sur (PRUEBA · sin planos)', code: 'HRS-27', client: 'Gobierno Regional', address: 'Av. Los Héroes 450, Arequipa' },
    [['Revisar expediente técnico', 'p1'], ['Solicitar licencia de obra', 'p2'], ['Estudio de suelos', 'p3']], false);

  const count = async (s) => (await db.all(s)).length;
  const live = tasks.filter((t) => !t.trashedAt);
  return {
    projects: await count('projects'), members: members.length, sheets: SHEETS.length, folders: FOLDERS.length,
    tasks: live.length, open: live.filter((t) => statusOf(t.status).open).length, closed: live.filter((t) => !statusOf(t.status).open).length,
    overdue: live.filter((t) => statusOf(t.status).open && t.dueDate && t.dueDate < iso(NOW)).length,
    byStatus: Object.fromEntries(['p1', 'p2', 'p3', 'done', 'verified'].map((s) => [s, live.filter((t) => t.status === s).length])),
    markups: await count('markups'), forms: await count('forms'), files: await count('files'), photos: photoCount, videos: videoCount, models: await count('models'),
  };
}, pdfs);
console.log(JSON.stringify(summary, null, 1));

// Copia .zip con el mismo código de la app (descarga) y sin las preferencias de este navegador de prueba (al restaurarla no
// deben cambiar el tema ni la configuración de quien la carga): se reescribe datos.json con prefs = null.
const dl = page.waitForEvent('download');
await page.evaluate(async () => {
  const { buildBackupZip } = await import('/js/devicebackup.js');
  const blob = await buildBackupZip();
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'copia.zip' });
  document.body.append(a);
  a.click();
});
const raw = path.join(OUT, 'raw.zip');
await (await dl).saveAs(raw);
console.log(`Copia de la app en ${raw}. Siguiente paso: python3 scripts/proyecto-prueba/sinprefs.py`);
console.log('errores', errors);
await browser.close();
await server.close();
process.exit(0);
