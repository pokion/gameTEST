import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { openDatabase, type SqliteDatabase } from './database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_MIGRATIONS_DIR = path.join(__dirname, 'migrations');

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export function runMigrations(
  db: SqliteDatabase,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR
): MigrationResult {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);

  if (!fs.existsSync(migrationsDir)) {
    logger.warn('Katalog migracji nie istnieje', { migrationsDir });
    return { applied: [], skipped: [] };
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const isAppliedStmt = db.prepare<[string], { name: string }>(
    'SELECT name FROM schema_migrations WHERE name = ?'
  );
  const recordAppliedStmt = db.prepare<[string, number]>(
    'INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)'
  );

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    const existing = isAppliedStmt.get(file);
    if (existing) {
      skipped.push(file);
      continue;
    }

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const applyMigration = db.transaction(() => {
      db.exec(sql);
      recordAppliedStmt.run(file, Date.now());
    });

    applyMigration();
    applied.push(file);
    logger.info('Zastosowano migrację', { migration: file });
  }

  return { applied, skipped };
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  const db = openDatabase(config.dbPath);
  try {
    const result = runMigrations(db);
    logger.info('Migracje zakończone', {
      appliedCount: result.applied.length,
      skippedCount: result.skipped.length,
    });
  } finally {
    db.close();
  }
}