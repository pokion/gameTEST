import { config } from '../config.js';
import { logger } from '../logger.js';
import { openDatabase } from './database.js';
import { runMigrations } from './migrate.js';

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
