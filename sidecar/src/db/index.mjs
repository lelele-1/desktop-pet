import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const projectRoot = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const defaultDbPath = resolve(projectRoot, '.local-data/desktop-pet.sqlite');
const migrationsDir = resolve(projectRoot, 'sidecar/migrations');

export function getDbPath() {
  return process.env.DESKTOP_PET_DB_PATH
    ? resolve(process.env.DESKTOP_PET_DB_PATH)
    : defaultDbPath;
}

export function openDatabase() {
  const dbPath = getDbPath();
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  return db;
}

export function migrate(db = openDatabase()) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map((row) => row.version)
  );

  const files = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    if (applied.has(version)) continue;

    const sql = readFileSync(join(migrationsDir, file), 'utf8');
    db.exec('BEGIN;');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        version,
        new Date().toISOString()
      );
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }

  return { applied: files.length, dbPath: getDbPath() };
}

export function recordEvent(db, event) {
  const now = new Date().toISOString();
  const row = {
    id: event.id ?? randomUUID(),
    type: event.type,
    source: event.source ?? 'system',
    title: event.title,
    start_at: event.start_at ?? now,
    end_at: event.end_at ?? null,
    metadata_json: JSON.stringify(event.metadata ?? {}),
    privacy_level: event.privacy_level ?? 'normal',
    created_at: now
  };

  db.prepare(`
    INSERT INTO events (
      id, type, source, title, start_at, end_at, metadata_json, privacy_level, created_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?
    )
  `).run(
    row.id,
    row.type,
    row.source,
    row.title,
    row.start_at,
    row.end_at,
    row.metadata_json,
    row.privacy_level,
    row.created_at
  );

  return row;
}
