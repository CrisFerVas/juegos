// Capa de persistencia local basada en IndexedDB.
// Almacenes de datos: projects, members, sheets (planos), tasks, files (blobs de imágenes).
// Almacenes internos: outbox (cambios pendientes de sincronizar) y meta (cursores, etc.).

import { currentUserId } from './sync.js'; // solo se usa al crear tareas (importación circular segura)

let dbName = 'obraplan';
const VERSION = 10;
export const STORES = ['projects', 'members', 'sheets', 'tasks', 'files', 'markups', 'forms', 'templates', 'folders', 'models', 'equipment', 'quantities', 'rfis', 'specs'];

let dbPromise;

/** Nombre de la base de datos local en uso (lo necesita el service worker para los avisos). */
export const currentDBName = () => dbName;

/** Cambia la base de datos local (una por usuario en modo servidor). Debe llamarse antes de usarla. */
export function configureDB(name) {
  if (name === dbName) return;
  dbName = name;
  dbPromise = null;
}

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (db.objectStoreNames.contains(name)) continue;
        const os = db.createObjectStore(name, { keyPath: 'id' });
        if (name !== 'projects') os.createIndex('projectId', 'projectId');
      }
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

/** Ejecuta `fn(tx)` en una transacción sobre uno o varios almacenes y devuelve lo que retorne `fn` (o el resultado de su petición). */
function run(stores, mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(stores, mode);
        const out = fn(tx);
        tx.oncomplete = () => resolve(out instanceof IDBRequest ? out.result : out);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      })
  );
}

// ---------- Seguimiento de cambios para la sincronización ----------
let tracking = false;
let onLocalChange = null;

/** Activa el registro de cambios locales en la bandeja de salida (modo servidor). */
export function enableTracking(callback) {
  tracking = true;
  onLocalChange = callback;
}

const outboxEntry = (store, id, projectId, op) => ({ key: `${store}:${id}`, store, id, projectId, op, at: Date.now() + Math.random() });

// Datos de versiones antiguas, importados o de copias: se completan al leerlos los campos que las pantallas dan
// por hechos (listas vacías, textos vacíos). No se reescriben en la base de datos hasta que se guarden.
const ARRAY_FIELDS = {
  projects: ['categories'],
  tasks: ['tags', 'checklist', 'photoIds', 'comments', 'activity'],
  equipment: ['photoIds'],
  rfis: ['photoIds', 'fileIds', 'answers', 'activity'],
};
const TEXT_FIELDS = { tasks: ['title', 'status', 'category', 'assigneeId', 'location', 'description', 'sheetId', 'dueDate', 'startDate'], members: ['name'], sheets: ['name', 'folder'], specs: ['name', 'folder'], rfis: ['title', 'question', 'assigneeId', 'sheetId', 'dueDate'] };
const DEFAULTS = { projects: { categories: () => [...DEFAULT_CATEGORIES] }, tasks: { status: () => 'p2', activity: () => [] } };
function normalize(store, obj) {
  if (!obj || typeof obj !== 'object') return obj;
  for (const k of ARRAY_FIELDS[store] || []) if (!Array.isArray(obj[k])) obj[k] = DEFAULTS[store]?.[k]?.() ?? [];
  for (const k of TEXT_FIELDS[store] || []) if (obj[k] == null) obj[k] = DEFAULTS[store]?.[k]?.() ?? '';
  return obj;
}
// Datos que vienen de fuera (un proyecto que te comparten, una copia, el servidor): los identificadores, colores y números van a
// atributos HTML y a estilos, y ahí no debe entrar nada que cierre el atributo (nº 237). Los textos se protegen al pintarlos con `esc()`.
const CODE_KEY = /^(id|kind|type|color|status|number|w|h|x|y|cx|cy|r|width|height|fontSize|opacity|angle|rotation|points|at|version)$|(Id|Ids|At)$/;
function cleanCodes(v, code = false) {
  if (typeof v === 'string') return code && /["'<>`]/.test(v) ? v.replace(/["'<>`]/g, '') : v;
  if (!v || typeof v !== 'object') return v;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) if (typeof v[i] !== 'number') v[i] = cleanCodes(v[i], code);
  } else if (Object.getPrototypeOf(v) === Object.prototype) {
    for (const k of Object.keys(v)) if (typeof v[k] !== 'number') v[k] = cleanCodes(v[k], CODE_KEY.test(k));
  }
  return v;
}
const normalizeAll = (store) => (list) => (ARRAY_FIELDS[store] || TEXT_FIELDS[store] ? list.map((o) => normalize(store, o)) : list);

export const db = {
  get: (store, id) => run(store, 'readonly', (tx) => tx.objectStore(store).get(id)).then((o) => normalize(store, o)),
  all: (store) => run(store, 'readonly', (tx) => tx.objectStore(store).getAll()).then(normalizeAll(store)),
  byProject: (store, projectId) => run(store, 'readonly', (tx) => tx.objectStore(store).index('projectId').getAll(projectId)).then(normalizeAll(store)),

  /** `restore`: viene de una copia de seguridad; en el servidor puede recuperar algo que se había borrado (nº 255). */
  async put(store, obj, { restore = false } = {}) {
    if (STORES.includes(store)) cleanCodes(obj);
    if (!tracking || !STORES.includes(store)) {
      await run(store, 'readwrite', (tx) => tx.objectStore(store).put(obj));
      return obj;
    }
    // Siempre posterior a la versión que se editó: con el reloj del teléfono atrasado, el servidor descartaba el cambio (nº 255)
    obj._rev = Math.max(Date.now(), (Number.isSafeInteger(obj._rev) ? obj._rev : 0) + 1);
    await run([store, 'outbox'], 'readwrite', (tx) => {
      tx.objectStore(store).put(obj);
      const box = tx.objectStore('outbox');
      const entry = outboxEntry(store, obj.id, store === 'projects' ? obj.id : obj.projectId, 'put');
      if (restore) box.put({ ...entry, restore });
      else box.get(entry.key).onsuccess = (e) => box.put(e.target.result?.restore ? { ...entry, restore: true } : entry);
    });
    onLocalChange?.();
    return obj;
  },

  async del(store, id) {
    if (!tracking || !STORES.includes(store)) return run(store, 'readwrite', (tx) => tx.objectStore(store).delete(id));
    await run([store, 'outbox'], 'readwrite', (tx) => {
      const os = tx.objectStore(store);
      os.get(id).onsuccess = (e) => {
        const obj = e.target.result;
        os.delete(id);
        if (obj) tx.objectStore('outbox').put(outboxEntry(store, id, store === 'projects' ? id : obj.projectId, 'del'));
      };
    });
    onLocalChange?.();
  },

  // Escrituras que llegan del servidor: no generan cambios pendientes.
  applyRemote: (store, obj) => run(store, 'readwrite', (tx) => tx.objectStore(store).put(cleanCodes(obj))),
  /** Como `applyRemote`, salvo que se haya editado aquí mientras llegaba (ese cambio saldrá en la próxima sincronización). */
  applyRemoteIfIdle: (store, obj) =>
    run([store, 'outbox'], 'readwrite', (tx) => {
      tx.objectStore('outbox').get(`${store}:${obj.id}`).onsuccess = (e) => {
        if (!e.target.result) tx.objectStore(store).put(cleanCodes(obj));
      };
    }),
  removeRemote: (store, id) => run(store, 'readwrite', (tx) => tx.objectStore(store).delete(id)),

  outboxAll: () => run('outbox', 'readonly', (tx) => tx.objectStore('outbox').getAll()),
  outboxCount: () => run('outbox', 'readonly', (tx) => tx.objectStore('outbox').count()),
  /** Elimina una entrada enviada, salvo que haya cambiado mientras tanto (se volverá a enviar). */
  outboxAck: (entry) =>
    run('outbox', 'readwrite', (tx) => {
      const os = tx.objectStore('outbox');
      os.get(entry.key).onsuccess = (e) => {
        if (e.target.result && e.target.result.at === entry.at) os.delete(entry.key);
      };
    }),
  metaGet: (key) => run('meta', 'readonly', (tx) => tx.objectStore('meta').get(key)).then((r) => r?.value),
  metaSet: (key, value) => run('meta', 'readwrite', (tx) => tx.objectStore('meta').put({ key, value })),
  metaDel: (key) => run('meta', 'readwrite', (tx) => tx.objectStore('meta').delete(key)),
  /** Borra del almacén interno todo lo que empiece por `prefix`. */
  metaDelAll: (prefix) => run('meta', 'readwrite', (tx) => tx.objectStore('meta').delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`))),
  /** Claves del almacén interno que empiezan por `prefix`. */
  metaKeys: (prefix) => run('meta', 'readonly', (tx) => tx.objectStore('meta').getAllKeys()).then((ks) => (ks || []).filter((k) => String(k).startsWith(prefix))),
};

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// ---------- Archivos (blobs) ----------
const urlCache = new Map();
let remoteFileFetcher = null;

/** Permite descargar del servidor los archivos de los que sólo se conocen los metadatos. */
export function setRemoteFileFetcher(fn) {
  remoteFileFetcher = fn;
}

export async function saveFile(projectId, blob, name = '') {
  const file = { id: uid(), projectId, blob, type: blob.type, name, size: blob.size, createdAt: Date.now() };
  await db.put('files', file);
  return file.id;
}

/** ¿Es un vídeo? (por el tipo del archivo o su extensión) */
const isVideoMeta = (f) => /^video\//.test(f?.type || f?.blob?.type || '') || /\.(mp4|mov|webm|mkv|3gp|m4v)$/i.test(f?.name || '');
/** ¿El archivo guardado es un vídeo? (las fotos de obra pueden incluir vídeos, nº 111) */
export async function fileIsVideo(id) {
  return isVideoMeta(await db.get('files', id).catch(() => null));
}

/** Peso en bytes de un archivo guardado (0 si no se sabe). */
export async function fileSize(id) {
  const f = await db.get('files', id).catch(() => null);
  return f?.blob?.size || f?.size || 0;
}

/** Dirección de un archivo ya leído, o '' si aún no (sin esperar). */
export const knownUrl = (id) => urlCache.get(id) || '';
export async function fileBlob(id) {
  if (!id) return null;
  const f = await db.get('files', id);
  if (!f) return null;
  if (!f.blob) {
    const blob = remoteFileFetcher ? await remoteFileFetcher(id).catch(() => null) : null;
    if (!blob) return null;
    f.blob = blob;
    await db.applyRemote('files', f);
  }
  return f.blob;
}

export async function fileUrl(id) {
  if (!id) return '';
  if (urlCache.has(id)) return urlCache.get(id);
  const blob = await fileBlob(id);
  if (!blob) return '';
  if (urlCache.has(id)) return urlCache.get(id);
  const url = URL.createObjectURL(blob);
  urlCache.set(id, url);
  return url;
}

// ---------- Miniaturas de fotos (nº 177) ----------
// Las fotos se guardan en calidad original (12-50 Mpx). Mostrarlas en las listas de miniaturas (ficha de tarea, partes,
// equipos, papelera) obligaba al teléfono a descodificar la foto entera para un cuadradito de 90 px: con muchas fotos,
// segundos de espera y cientos de MB. Ahora se usa una miniatura JPEG de THUMB_PX guardada en el almacén interno
// `meta` (por dispositivo: no se sincroniza ni va en las copias; se rehace si falta). Una a una, para no juntar picos.
const THUMB_PX = 360;
const thumbKey = (id) => `thumb:v1:${id}`;
/** Vistas de un plano a tamaño de pantalla (nº 256, sheetpreview.js). */
export const viewKey = (id) => `view:v1:${id}`;
/** Texto leído de un documento de Especificaciones (nº 289), en `meta`: cada dispositivo lo lee de su archivo. */
export const specKey = (id) => `spectext:v1:${id}`;
/** Preguntas hechas a las Especificaciones de un proyecto, solo en este dispositivo. */
export const chatKey = (projectId) => `specchat:${projectId}`;
/** Qué trazos hay en cada parte de un plano PDF (nº 268, sharpworker.js): se calcula una vez por dispositivo. */
export const mapKey = (id, page = '') => `map:v1:${id}:${page}`;
/** Guarda el mapa hecho al subir el plano (si no cabe, se hará al abrirlo). */
export const storeMap = (pdfFileId, p) => (pdfFileId && p.map ? db.metaSet(mapKey(pdfFileId, p.pdfPage), p.map).catch(() => {}) : Promise.resolve());
const thumbUrls = new Map();
let thumbQueue = Promise.resolve();

/** Crea la miniatura de una foto a partir de una imagen o ImageBitmap ya cargados y la guarda. */
export async function storeThumb(id, source, w, h) {
  const k = Math.min(1, THUMB_PX / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
  c.width = c.height = 0;
  if (blob) await db.metaSet(thumbKey(id), blob).catch(() => {});
  return blob;
}

/** Dirección de la miniatura de una foto (la crea la primera vez). Vídeos y archivos que no son imagen: ''. */
export async function thumbUrl(id) {
  if (!id) return '';
  if (thumbUrls.has(id)) return thumbUrls.get(id);
  let blob = await db.metaGet(thumbKey(id)).catch(() => null);
  if (!blob) {
    const f = await db.get('files', id).catch(() => null);
    if (!f || isVideoMeta(f) || !/^image\//.test(f.type || f.blob?.type || 'image/')) return '';
    // En cola: una foto grande cada vez
    const job = thumbQueue.then(async () => {
      const src = await fileBlob(id);
      if (!src) return null;
      const bmp = await createImageBitmap(src);
      try {
        return await storeThumb(id, bmp, bmp.width, bmp.height);
      } finally {
        bmp.close?.();
      }
    });
    thumbQueue = job.catch(() => null);
    blob = await job.catch(() => null);
    if (!blob) return fileUrl(id); // no se pudo reducir: la foto entera, como antes
  }
  if (thumbUrls.has(id)) return thumbUrls.get(id);
  const url = URL.createObjectURL(blob);
  thumbUrls.set(id, url);
  return url;
}

function forgetFileUrl(id) {
  if (thumbUrls.has(id)) {
    URL.revokeObjectURL(thumbUrls.get(id));
    thumbUrls.delete(id);
  }
  if (urlCache.has(id)) {
    URL.revokeObjectURL(urlCache.get(id));
    urlCache.delete(id);
  }
}

/** Olvida todo lo que este dispositivo guardó de un archivo borrado: su miniatura, su vista, su mapa y su texto leído. */
export function forgetFile(id) {
  forgetFileUrl(id);
  return Promise.all([db.metaDel(thumbKey(id)), db.metaDel(viewKey(id)), db.metaDelAll(mapKey(id)), db.metaDel(specKey(id))]).catch(() => {});
}

export async function deleteFile(id) {
  await db.del('files', id);
  forgetFile(id);
}

/** Borra del dispositivo todos los datos de un proyecto sin generar cambios pendientes. */
export async function removeProjectLocal(projectId) {
  for (const store of STORES.filter((s) => s !== 'projects')) {
    for (const it of await db.byProject(store, projectId)) {
      if (store === 'files') await forgetFile(it.id);
      await db.removeRemote(store, it.id);
    }
  }
  await db.metaDel(chatKey(projectId)).catch(() => {});
  await db.removeRemote('projects', projectId);
}

// ---------- Proyectos ----------
const DEFAULT_CATEGORIES = [
  'General', 'Albañilería', 'Estructura', 'Electricidad', 'Fontanería',
  'Climatización', 'Carpintería', 'Pintura', 'Seguridad', 'Acabados',
];

export async function createProject(data) {
  const project = {
    id: uid(),
    name: data.name,
    code: data.code || '',
    address: data.address || '',
    client: data.client || '',
    categories: data.categories || [...DEFAULT_CATEGORIES],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  await db.put('projects', project);
  return project;
}

export async function deleteProject(projectId) {
  if (tracking) {
    // El servidor elimina todo el contenido al borrar el proyecto.
    await removeProjectLocal(projectId);
    await run('outbox', 'readwrite', (tx) => tx.objectStore('outbox').put(outboxEntry('projects', projectId, projectId, 'del')));
    onLocalChange?.();
    return;
  }
  for (const store of STORES.filter((s) => s !== 'projects')) {
    for (const it of await db.byProject(store, projectId)) {
      if (store === 'files') await deleteFile(it.id);
      else await db.del(store, it.id);
    }
  }
  await db.metaDel(chatKey(projectId)).catch(() => {});
  await db.del('projects', projectId);
}

// ---------- Tareas ----------
export const STATUSES = [
  { id: 'p1', label: 'Prioridad alta', short: 'Alta', color: '#dc2626', open: true },
  { id: 'p2', label: 'Prioridad media', short: 'Media', color: '#ea580c', open: true },
  { id: 'p3', label: 'Prioridad baja', short: 'Baja', color: '#2563eb', open: true },
  { id: 'done', label: 'Completada', short: 'Completada', color: '#16a34a', open: false },
  { id: 'verified', label: 'Verificada', short: 'Verificada', color: '#475569', open: false },
];
export const statusOf = (id) => STATUSES.find((s) => s.id === id) || STATUSES[0];

export async function createTask(project, data, author = '') {
  // Número consecutivo por proyecto. Si dos personas crean tareas sin conexión a la vez,
  // el servidor renumera la que llegue en segundo lugar.
  const existing = await db.byProject('tasks', project.id);
  const number = existing.reduce((max, t) => Math.max(max, t.number || 0), 0) + 1;
  const now = Date.now();
  const task = {
    id: uid(),
    projectId: project.id,
    number,
    title: data.title || 'Tarea sin título',
    status: data.status || 'p2',
    category: data.category || project.categories[0] || 'General',
    assigneeId: data.assigneeId || '',
    startDate: data.startDate || '',
    dueDate: data.dueDate || '',
    location: data.location || '',
    description: data.description || '',
    tags: data.tags || [],
    sheetId: data.sheetId || '',
    x: data.x ?? null,
    y: data.y ?? null,
    checklist: data.checklist || [],
    photoIds: data.photoIds || [],
    ...(data.photoPinId ? { photoPinId: data.photoPinId } : {}), // creada desde las fotos de ese punto (se dibuja pegada a él)
    comments: [],
    activity: [{ at: now, by: author, text: 'Tarea creada' }],
    createdById: data.createdById || currentUserId(), // quién la creó: solo esa persona puede modificarla
    createdBy: author,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  };
  await db.put('tasks', task);
  return task;
}

export async function saveTask(task, activityText, author = '') {
  task.updatedAt = Date.now();
  if (activityText) task.activity.push({ at: task.updatedAt, by: author, text: activityText });
  await db.put('tasks', task);
  return task;
}

/**
 * Cambia el estado de una tarea con la verificación en dos pasos (nº 131): «Completada» = la persona que la hizo dice que está
 * terminada (queda pendiente de verificar); «Verificada» = quien la creó o el administrador lo comprueba. Guarda quién y cuándo
 * y recuerda la prioridad que tenía, para volver a ella si se rechaza. Devuelve el texto del historial.
 */
export function applyStatus(task, nextId, by = '') {
  const prev = statusOf(task.status);
  const next = statusOf(nextId);
  const now = Date.now();
  if (prev.open) task.reopenStatus = prev.id;
  task.status = next.id;
  if (prev.open && !next.open) task.completedAt = now;
  if (next.open) Object.assign(task, { completedAt: null, completedBy: null, verifiedBy: null, verifiedAt: null });
  if (next.id === 'done') Object.assign(task, { completedBy: by, verifiedBy: null, verifiedAt: null });
  if (next.id === 'verified') {
    if (prev.open) task.completedBy = by;
    Object.assign(task, { verifiedBy: by, verifiedAt: now });
  }
  return `Estado: ${prev.short} → ${next.short}`;
}

/** Rechazar una tarea completada (nº 131): vuelve a abrirse con su prioridad y el motivo queda como comentario. */
export function rejectTask(task, reason, by = '') {
  const prev = statusOf(task.status);
  const back = statusOf(task.reopenStatus && statusOf(task.reopenStatus).open ? task.reopenStatus : 'p1');
  const now = Date.now();
  task.status = back.id;
  Object.assign(task, { completedAt: null, completedBy: null, verifiedBy: null, verifiedAt: null });
  task.rejections = [...(task.rejections || []), { by, at: now, reason }];
  task.comments.push({ id: uid(), by, at: now, text: `✗ Rechazada: ${reason}` });
  return `Estado: ${prev.short} → ${back.short} (rechazada)`;
}

export function isOverdue(task) {
  if (!task.dueDate || !statusOf(task.status).open) return false;
  return task.dueDate < todayISO();
}

/** Día (AAAA-MM-DD) en la hora del dispositivo. Con `toISOString()` a secas sale el día de Londres: en Perú, desde las 19:00, el siguiente (nº 255). */
export function dayISO(at = Date.now()) {
  const d = new Date(at);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}
export const todayISO = () => dayISO();

// ---------- Copia de seguridad ----------
function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export async function exportProject(projectId) {
  const out = { format: 'obraplan-backup', version: 1, exportedAt: new Date().toISOString() };
  out.project = await db.get('projects', projectId);
  for (const store of ['members', 'sheets', 'tasks', 'markups', 'forms', 'templates', 'folders', 'models', 'equipment', 'quantities', 'rfis', 'specs']) out[store] = await db.byProject(store, projectId);
  const files = await db.byProject('files', projectId);
  out.files = [];
  for (const f of files) {
    if (!f.blob) {
      // Archivo sincronizado que aún no se había descargado en este dispositivo.
      await fileUrl(f.id);
      f.blob = (await db.get('files', f.id))?.blob;
      if (!f.blob) continue;
    }
    out.files.push({ id: f.id, name: f.name, type: f.type, createdAt: f.createdAt, data: await blobToDataURL(f.blob) });
  }
  return out;
}

export async function importProject(backup) {
  if (!backup || backup.format !== 'obraplan-backup') throw new Error('Archivo de copia no válido');
  // Se reasignan los IDs para poder importar varias veces sin colisiones.
  const map = new Map();
  const remap = (id) => {
    if (!id) return id;
    if (!map.has(id)) map.set(id, uid());
    return map.get(id);
  };
  const remapStages = (stages) => (stages && typeof stages === 'object'
    ? Object.fromEntries(Object.entries(stages).map(([k, v]) => [remap(k), v]))
    : undefined);
  const project = {
    ...backup.project,
    id: remap(backup.project.id),
    ...(backup.project.logoCompanyId ? { logoCompanyId: remap(backup.project.logoCompanyId) } : {}),
    ...(backup.project.logoClientId ? { logoClientId: remap(backup.project.logoClientId) } : {}),
    updatedAt: Date.now(),
  };
  if (project.planScale?.sheetId) project.planScale = { ...project.planScale, sheetId: remap(project.planScale.sheetId) };
  const pid = project.id;
  await db.put('projects', project);
  for (const f of backup.files || []) {
    const blob = await (await fetch(f.data)).blob();
    await db.put('files', { id: remap(f.id), projectId: pid, blob, type: f.type, name: f.name, size: blob.size, createdAt: f.createdAt || Date.now() }); // la fecha de cada foto (nº 291)
  }
  for (const m of backup.members || []) await db.put('members', { ...m, id: remap(m.id), projectId: pid });
  for (const s of backup.sheets || []) {
    const files = (v) => ({ fileId: remap(v.fileId), thumbId: remap(v.thumbId), pdfFileId: remap(v.pdfFileId) });
    await db.put('sheets', { ...s, id: remap(s.id), projectId: pid, ...files(s), versions: (s.versions || []).map((v) => ({ ...v, ...files(v) })) });
  }
  for (const m of backup.markups || []) {
    // Las anotaciones de fotos apuntan a la foto ('photo:<id>'), no a un plano
    const sheetId = String(m.sheetId || '').startsWith('photo:') ? `photo:${remap(m.sheetId.slice(6))}` : remap(m.sheetId);
    await db.put('markups', { ...m, id: remap(m.id), projectId: pid, sheetId, ...(m.photoIds ? { photoIds: m.photoIds.map(remap) } : {}),
      ...(m.fileIds ? { fileIds: m.fileIds.map(remap) } : {}), ...(m.targetSheetId ? { targetSheetId: remap(m.targetSheetId) } : {}), ...(m.targetModelId ? { targetModelId: remap(m.targetModelId) } : {}), ...(m.itemId ? { itemId: remap(m.itemId) } : {}) });
  }
  for (const f of backup.folders || []) await db.put('folders', { ...f, id: remap(f.id), projectId: pid });
  for (const m of backup.models || []) await db.put('models', { ...m, id: remap(m.id), projectId: pid, fileId: remap(m.fileId), ...(m.thumbId ? { thumbId: remap(m.thumbId) } : {}) });
  for (const e of backup.equipment || []) {
    const photoStages = remapStages(e.photoStages);
    await db.put('equipment', { ...e, id: remap(e.id), projectId: pid, photoIds: (e.photoIds || []).map(remap), ...(photoStages ? { photoStages } : {}), ...(e.pins ? { pins: e.pins.map((x) => ({ ...x, sheetId: remap(x.sheetId) })) } : {}) });
  }
  for (const q of backup.quantities || []) await db.put('quantities', { ...q, id: remap(q.id), projectId: pid });
  for (const s of backup.specs || []) await db.put('specs', { ...s, id: remap(s.id), projectId: pid, fileId: remap(s.fileId) });
  for (const r of backup.rfis || []) {
    await db.put('rfis', { ...r, id: remap(r.id), projectId: pid, sheetId: remap(r.sheetId), assigneeId: remap(r.assigneeId), photoIds: (r.photoIds || []).map(remap), fileIds: (r.fileIds || []).map(remap),
      answers: (r.answers || []).map((a) => ({ ...a, photoIds: (a.photoIds || []).map(remap) })) });
  }
  for (const t of backup.templates || []) await db.put('templates', { ...t, id: remap(t.id), projectId: pid });
  for (const fm of backup.forms || []) {
    // Las plantillas incluidas ('tpl-...') conservan su identificador
    const values = Object.fromEntries(Object.entries(fm.values || {}).map(([k, v]) => [k, v && typeof v === 'object' && v.taskId ? { ...v, taskId: remap(v.taskId) } : v]));
    await db.put('forms', {
      ...fm,
      id: remap(fm.id),
      projectId: pid,
      templateId: String(fm.templateId).startsWith('tpl-') ? fm.templateId : remap(fm.templateId),
      values,
      photoIds: (fm.photoIds || []).map(remap),
      signature: fm.signature ? { ...fm.signature, fileId: remap(fm.signature.fileId) } : null,
      linkedTaskIds: (fm.linkedTaskIds || []).map(remap),
    });
  }
  for (const t of backup.tasks || []) {
    const photoStages = remapStages(t.photoStages);
    await db.put('tasks', {
      ...t,
      id: remap(t.id),
      projectId: pid,
      sheetId: remap(t.sheetId),
      assigneeId: remap(t.assigneeId),
      photoIds: (t.photoIds || []).map(remap),
      ...(photoStages ? { photoStages } : {}),
      comments: (t.comments || []).map((c) => (c.audioId ? { ...c, audioId: remap(c.audioId) } : c)), // notas de voz (nº 212)
      ...(t.photoPinId ? { photoPinId: remap(t.photoPinId) } : {}),
    });
  }
  return project;
}
