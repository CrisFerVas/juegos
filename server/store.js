// Persistencia del servidor con SQLite (módulo integrado en Node >= 22.5).
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';

export const SYNCED_STORES = ['projects', 'members', 'sheets', 'tasks', 'files', 'markups', 'forms', 'templates', 'folders', 'models', 'equipment', 'quantities', 'rfis', 'specs'];
export const ROLES = ['admin', 'miembro', 'seguidor'];

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  PRAGMA synchronous = NORMAL;
  PRAGMA secure_delete = ON; -- lo borrado (cuentas, códigos, proyectos) se sobrescribe, no queda en el archivo (nº 267)
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    pass TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    last_seen INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS memberships (
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (project_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS invitations (
    project_id TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL,
    invited_by TEXT,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (project_id, email)
  );
  CREATE TABLE IF NOT EXISTS docs (
    store TEXT NOT NULL,
    id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    data TEXT,
    rev INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0,
    seq INTEGER NOT NULL,
    updated_by TEXT,
    PRIMARY KEY (store, id)
  );
  CREATE INDEX IF NOT EXISTS docs_project_seq ON docs (project_id, seq);
  CREATE TABLE IF NOT EXISTS recovery_codes (
    user_id TEXT NOT NULL,
    hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, hash)
  );
  CREATE TABLE IF NOT EXISTS reset_codes (
    hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  -- Código enviado por correo para confirmar un email (el de la cuenta nueva o el nuevo al cambiarlo, nº 251)
  CREATE TABLE IF NOT EXISTS email_codes (
    user_id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    tries INTEGER NOT NULL DEFAULT 0
  );
  -- Registro de seguridad (nº 267): accesos, contraseñas, permisos. Sin contraseñas ni códigos; se borra al año
  CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    user_id TEXT,
    event TEXT NOT NULL,
    detail TEXT,
    ip TEXT,
    device TEXT
  );
  CREATE INDEX IF NOT EXISTS audit_user ON audit (user_id, at);
  CREATE INDEX IF NOT EXISTS audit_at ON audit (at);
  -- Índices para que las consultas frecuentes no recorran toda la tabla con muchos usuarios (nº 209)
  CREATE INDEX IF NOT EXISTS memberships_user ON memberships (user_id);
  CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
  CREATE INDEX IF NOT EXISTS sessions_seen ON sessions (last_seen);
  CREATE INDEX IF NOT EXISTS invitations_email ON invitations (email);
  CREATE INDEX IF NOT EXISTS docs_number ON docs (store, project_id, json_extract(data, '$.number')) WHERE deleted = 0;
  -- Copias de seguridad en la nube (nº 209): cada copia guarda sus datos comprimidos aquí y la lista de archivos que usa;
  -- el contenido de los archivos va en disco (DATA_DIR/backups/<usuario>/), una sola vez aunque esté en varias copias.
  CREATE TABLE IF NOT EXISTS backups (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    device TEXT,
    projects INTEGER NOT NULL DEFAULT 0,
    files INTEGER NOT NULL DEFAULT 0,
    files_bytes INTEGER NOT NULL DEFAULT 0,
    data_bytes INTEGER NOT NULL DEFAULT 0,
    data BLOB NOT NULL
  );
  CREATE INDEX IF NOT EXISTS backups_user ON backups (user_id, created_at);
  CREATE TABLE IF NOT EXISTS backup_blobs (
    user_id TEXT NOT NULL,
    file_id TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, file_id)
  );
  CREATE TABLE IF NOT EXISTS backup_refs (
    backup_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    file_id TEXT NOT NULL,
    PRIMARY KEY (backup_id, file_id)
  );
  CREATE INDEX IF NOT EXISTS backup_refs_file ON backup_refs (user_id, file_id);
`;

/** Columnas añadidas después de la primera versión (las bases de datos antiguas se amplían al abrir). */
const MIGRATIONS = [['sessions', 'agent', 'TEXT'], ['users', 'prefs', 'TEXT'], ['backups', 'changes', 'INTEGER'],
  ['users', 'verified_at', 'INTEGER'], ['invitations', 'token', 'TEXT'], ['invitations', 'expires_at', 'INTEGER'],
  ['memberships', 'owner', 'INTEGER'], ['users', 'totp', 'TEXT'], ['users', 'totp_on', 'INTEGER'], ['users', 'totp_step', 'INTEGER']];

/** El propietario pasa al administrador más antiguo en los proyectos que no tienen (nº 252). `where`: limita a un proyecto. */
const CLAIM_OWNER = (where) => `UPDATE memberships AS m SET owner = 1 WHERE ${where} m.role = 'admin'
  AND NOT EXISTS (SELECT 1 FROM memberships o WHERE o.project_id = m.project_id AND o.owner = 1)
  AND m.user_id = (SELECT a.user_id FROM memberships a WHERE a.project_id = m.project_id AND a.role = 'admin' ORDER BY a.created_at, a.rowid LIMIT 1)`;

export function openStore(file) {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  for (const [table, col, type] of MIGRATIONS) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }
  // Invitaciones personales (nº 251): cada una con su enlace y su caducidad. Las antiguas reciben los suyos (la tabla `invite_links`, de los
  // enlaces que servían para cualquiera, ya no se usa).
  db.exec(`UPDATE invitations SET token = lower(hex(randomblob(18))), expires_at = ${Date.now() + 7 * 86400000} WHERE token IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS invitations_token ON invitations (token)`);
  db.exec(CLAIM_OWNER('')); // proyectos anteriores al propietario
  // Versión 1 (nº 211): la tabla de sesiones guarda el hash SHA-256 del token, no el token. Las bases de datos anteriores se
  // convierten una vez al abrir, sin cerrar ninguna sesión (quien robe una copia de la base de datos no puede entrar con ella).
  if (db.prepare('PRAGMA user_version').get().user_version < 1) {
    const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
    const rows = db.prepare('SELECT token FROM sessions').all();
    const upd = db.prepare('UPDATE sessions SET token = ? WHERE token = ?');
    db.exec('BEGIN');
    for (const r of rows) upd.run(hash(r.token), r.token);
    db.exec('PRAGMA user_version = 1');
    db.exec('COMMIT');
  }
  let seq = db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM docs').get().s;

  const q = {
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    userById: db.prepare('SELECT id, email, name, created_at, verified_at, totp_on FROM users WHERE id = ?'),
    insertUser: db.prepare('INSERT INTO users (id, email, name, pass, created_at) VALUES (?, ?, ?, ?, ?)'),
    updateUserName: db.prepare('UPDATE users SET name = ? WHERE id = ?'),
    updateUserEmail: db.prepare('UPDATE users SET email = ?, verified_at = NULL WHERE id = ?'),
    updateUserPass: db.prepare('UPDATE users SET pass = ? WHERE id = ?'),
    userPass: db.prepare('SELECT pass FROM users WHERE id = ?'),
    userTotp: db.prepare('SELECT totp, totp_on, totp_step FROM users WHERE id = ?'),
    setTotp: db.prepare('UPDATE users SET totp = ?, totp_on = ?, totp_step = ? WHERE id = ?'),
    setTotpStep: db.prepare('UPDATE users SET totp_step = ? WHERE id = ?'),
    insertAudit: db.prepare('INSERT INTO audit (at, user_id, event, detail, ip, device) VALUES (?, ?, ?, ?, ?, ?)'),
    auditOf: db.prepare('SELECT at, event, detail, ip, device FROM audit WHERE user_id = ? ORDER BY at DESC, id DESC LIMIT ?'),
    auditAll: db.prepare('SELECT a.*, u.email FROM audit a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.at DESC, a.id DESC LIMIT ?'),
    knownDevice: db.prepare(`SELECT 1 FROM audit WHERE user_id = ? AND event IN ('entrar', 'registro') AND device = ? LIMIT 1`),
    deleteOldAudit: db.prepare('DELETE FROM audit WHERE at < ?'),
    deleteAuditOf: db.prepare('DELETE FROM audit WHERE user_id = ?'),
    myTasks: db.prepare(`SELECT data FROM docs WHERE project_id = ? AND store = 'tasks' AND deleted = 0 AND json_extract(data, '$.createdById') = ?`),
    myCards: db.prepare(`SELECT data FROM docs WHERE project_id = ? AND store = 'members' AND deleted = 0 AND lower(trim(json_extract(data, '$.email'))) = ?`),
    userPrefs: db.prepare('SELECT prefs FROM users WHERE id = ?'),
    updateUserPrefs: db.prepare('UPDATE users SET prefs = ? WHERE id = ?'),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
    insertSession: db.prepare('INSERT INTO sessions (token, user_id, created_at, last_seen, agent) VALUES (?, ?, ?, ?, ?)'),
    sessionsOf: db.prepare('SELECT token, agent, created_at, last_seen FROM sessions WHERE user_id = ? ORDER BY last_seen DESC'),
    deleteSessionsOf: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
    deleteOtherSessions: db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?'),
    recoveryCount: db.prepare('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ?'),
    recoveryCode: db.prepare('SELECT 1 FROM recovery_codes WHERE user_id = ? AND hash = ?'),
    insertRecovery: db.prepare('INSERT INTO recovery_codes (user_id, hash, created_at) VALUES (?, ?, ?)'),
    deleteRecovery: db.prepare('DELETE FROM recovery_codes WHERE user_id = ? AND hash = ?'),
    deleteRecoveryOf: db.prepare('DELETE FROM recovery_codes WHERE user_id = ?'),
    resetCode: db.prepare('SELECT * FROM reset_codes WHERE hash = ?'),
    insertResetCode: db.prepare('INSERT INTO reset_codes (hash, user_id, expires_at) VALUES (?, ?, ?)'),
    deleteResetCode: db.prepare('DELETE FROM reset_codes WHERE hash = ?'),
    deleteResetCodesOf: db.prepare('DELETE FROM reset_codes WHERE user_id = ?'),
    deleteOldResetCodes: db.prepare('DELETE FROM reset_codes WHERE expires_at < ?'),
    emailCode: db.prepare('SELECT * FROM email_codes WHERE user_id = ?'),
    setEmailCode: db.prepare(`INSERT INTO email_codes (user_id, email, hash, expires_at, tries) VALUES (?, ?, ?, ?, 0)
      ON CONFLICT (user_id) DO UPDATE SET email = excluded.email, hash = excluded.hash, expires_at = excluded.expires_at, tries = 0`),
    tryEmailCode: db.prepare('UPDATE email_codes SET tries = tries + 1 WHERE user_id = ?'),
    deleteEmailCode: db.prepare('DELETE FROM email_codes WHERE user_id = ?'),
    verifyUser: db.prepare('UPDATE users SET email = ?, verified_at = ? WHERE id = ?'),
    membershipsOf: db.prepare('SELECT project_id, role FROM memberships WHERE user_id = ?'),
    memberCountOf: db.prepare('SELECT COUNT(*) AS n FROM memberships WHERE user_id = ?'),
    memberCount: db.prepare('SELECT COUNT(*) AS n FROM memberships WHERE project_id = ?'),
    session: db.prepare('SELECT * FROM sessions WHERE token = ?'),
    touchSession: db.prepare('UPDATE sessions SET last_seen = ? WHERE token = ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
    rolesOf: db.prepare('SELECT project_id, role, owner FROM memberships WHERE user_id = ?'),
    role: db.prepare('SELECT role, owner FROM memberships WHERE project_id = ? AND user_id = ?'),
    setMembership: db.prepare(`INSERT INTO memberships (project_id, user_id, role, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (project_id, user_id) DO UPDATE SET role = excluded.role`),
    claimOwner: db.prepare(CLAIM_OWNER('m.project_id = ? AND')),
    memberByEmail: db.prepare(`SELECT 1 FROM docs WHERE store = 'members' AND project_id = ? AND deleted = 0 AND lower(trim(json_extract(data, '$.email'))) = ? LIMIT 1`),
    memberDocs: db.prepare(`SELECT COUNT(*) AS n FROM docs WHERE store = 'members' AND project_id = ? AND deleted = 0`),
    deleteMembership: db.prepare('DELETE FROM memberships WHERE project_id = ? AND user_id = ?'),
    projectMembers: db.prepare(`SELECT u.id AS userId, u.name, u.email, m.role, m.owner FROM memberships m
      JOIN users u ON u.id = m.user_id WHERE m.project_id = ? ORDER BY u.name`),
    adminCount: db.prepare(`SELECT COUNT(*) AS n FROM memberships WHERE project_id = ? AND role = 'admin'`),
    invitationsOf: db.prepare('SELECT email, role, token, created_at, expires_at FROM invitations WHERE project_id = ? ORDER BY email'),
    invitationCount: db.prepare('SELECT COUNT(*) AS n FROM invitations WHERE project_id = ?'),
    invitationsForEmail: db.prepare('SELECT * FROM invitations WHERE email = ? AND expires_at > ? ORDER BY created_at'),
    invitationByToken: db.prepare('SELECT * FROM invitations WHERE token = ?'),
    setInvitation: db.prepare(`INSERT INTO invitations (project_id, email, role, invited_by, created_at, token, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (project_id, email) DO UPDATE SET role = excluded.role, invited_by = excluded.invited_by, created_at = excluded.created_at,
      token = excluded.token, expires_at = excluded.expires_at`),
    deleteOldInvitations: db.prepare('DELETE FROM invitations WHERE expires_at < ?'),
    deleteInvitation: db.prepare('DELETE FROM invitations WHERE project_id = ? AND email = ?'),
    doc: db.prepare('SELECT * FROM docs WHERE store = ? AND id = ?'),
    projectKnown: db.prepare(`SELECT 1 FROM docs WHERE project_id = ? UNION SELECT 1 FROM memberships WHERE project_id = ? LIMIT 1`),
    upsertDoc: db.prepare(`INSERT INTO docs (store, id, project_id, data, rev, deleted, seq, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (store, id) DO UPDATE SET data = excluded.data, rev = excluded.rev, deleted = excluded.deleted,
      seq = excluded.seq, updated_by = excluded.updated_by`),
    changesPage: db.prepare('SELECT * FROM docs WHERE project_id = ? AND seq > ? ORDER BY seq LIMIT ?'),
    // Números consecutivos por proyecto (tareas y partes)
    numberTaken: db.prepare(`SELECT 1 FROM docs WHERE store = ? AND project_id = ? AND deleted = 0 AND id <> ?
      AND json_extract(data, '$.number') = ? LIMIT 1`),
    maxNumber: db.prepare(`SELECT COALESCE(MAX(json_extract(data, '$.number')), 0) AS n FROM docs
      WHERE store = ? AND project_id = ? AND deleted = 0`),
    deleteProjectDocs: db.prepare(`DELETE FROM docs WHERE project_id = ? AND store <> 'projects'`),
    deleteProjectMemberships: db.prepare('DELETE FROM memberships WHERE project_id = ?'),
    deleteProjectInvitations: db.prepare('DELETE FROM invitations WHERE project_id = ?'),
    deleteOldSessions: db.prepare('DELETE FROM sessions WHERE last_seen < ? OR created_at < ?'),
    // Copias en la nube (nº 209)
    backupsOf: db.prepare('SELECT id, created_at, device, projects, files, files_bytes, data_bytes, changes FROM backups WHERE user_id = ? ORDER BY created_at DESC'),
    backup: db.prepare('SELECT * FROM backups WHERE id = ? AND user_id = ?'),
    insertBackup: db.prepare(`INSERT INTO backups (id, user_id, created_at, device, projects, files, files_bytes, data_bytes, data, changes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    deleteBackup: db.prepare('DELETE FROM backups WHERE id = ? AND user_id = ?'),
    deleteBackupsOf: db.prepare('DELETE FROM backups WHERE user_id = ?'),
    blob: db.prepare('SELECT size FROM backup_blobs WHERE user_id = ? AND file_id = ?'),
    upsertBlob: db.prepare(`INSERT INTO backup_blobs (user_id, file_id, size, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, file_id) DO UPDATE SET size = excluded.size, created_at = excluded.created_at`),
    blobBytes: db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM backup_blobs WHERE user_id = ?'),
    insertRef: db.prepare('INSERT OR IGNORE INTO backup_refs (backup_id, user_id, file_id) VALUES (?, ?, ?)'),
    deleteRefs: db.prepare('DELETE FROM backup_refs WHERE backup_id = ?'),
    deleteRefsOf: db.prepare('DELETE FROM backup_refs WHERE user_id = ?'),
    // Archivos que ninguna copia usa (subidos hace más de una hora: los recientes pueden ser de una copia que aún se está subiendo)
    orphanBlobs: db.prepare(`SELECT b.file_id FROM backup_blobs b WHERE b.user_id = ? AND b.created_at < ?
      AND NOT EXISTS (SELECT 1 FROM backup_refs r WHERE r.user_id = b.user_id AND r.file_id = b.file_id)`),
    deleteBlob: db.prepare('DELETE FROM backup_blobs WHERE user_id = ? AND file_id = ?'),
    deleteBlobsOf: db.prepare('DELETE FROM backup_blobs WHERE user_id = ?'),
    backupUsers: db.prepare('SELECT DISTINCT user_id FROM backup_blobs'),
  };

  return {
    db,
    q,
    nextSeq: () => ++seq,
    currentSeq: () => seq,
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const out = fn();
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    close: () => db.close(),
  };
}
