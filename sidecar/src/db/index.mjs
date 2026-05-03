import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const projectRoot = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const defaultDbPath = resolve(projectRoot, '.local-data/desktop-pet.sqlite');
const migrationsDir = resolve(projectRoot, 'sidecar/migrations');

export function getProjectRoot() {
  return projectRoot;
}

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

export function getSetting(db, key) {
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key);
  return row ? JSON.parse(row.value_json) : null;
}

export function setSetting(db, key, value) {
  db.prepare(`
    INSERT INTO settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(key, JSON.stringify(value), new Date().toISOString());
  return value;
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

export function getEventsForDate(db, date) {
  return db.prepare(`
    SELECT * FROM events
    WHERE substr(start_at, 1, 10) = ?
    ORDER BY start_at DESC
    LIMIT 200
  `).all(date).map((row) => ({
    ...row,
    metadata: JSON.parse(row.metadata_json || '{}')
  }));
}

export function upsertDailySummary(db, date, summary) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO daily_summaries (date, summary_json, created_at, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(date) DO UPDATE SET summary_json = excluded.summary_json, updated_at = excluded.updated_at
  `).run(date, JSON.stringify(summary), now, now);
  return { date, ...summary, updated_at: now };
}

export function getDailySummary(db, date) {
  const row = db.prepare('SELECT * FROM daily_summaries WHERE date = ?').get(date);
  return row ? { date: row.date, ...JSON.parse(row.summary_json), updated_at: row.updated_at } : null;
}
