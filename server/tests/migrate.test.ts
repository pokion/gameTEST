import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';

describe('migracje bazy danych SQLite', () => {
  let db: SqliteDatabase | null = null;

  afterEach(() => {
    if (db) {
      db.close();
      db = null;
    }
  });

  it('tworzy wszystkie wymagane tabele na bazie w pamięci i jest idempotentna', () => {
    db = openDatabase(':memory:');

    const firstRun = runMigrations(db);
    expect(firstRun.applied).toContain('001_init.sql');

    const secondRun = runMigrations(db);
    expect(secondRun.applied).toEqual([]);
    expect(secondRun.skipped).toContain('001_init.sql');

    const rows = db
      .prepare<[], { name: string }>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
      )
      .all();
    const tableNames = rows.map((row) => row.name);

    expect(tableNames).toEqual(
      expect.arrayContaining([
        'schema_migrations',
        'users',
        'wallets',
        'ledger',
        'inventory',
        'farms',
        'plots',
      ])
    );
  });

  it('odrzuca ujemne saldo w tabeli wallets przez warunek CHECK (coins >= 0)', () => {
    db = openDatabase(':memory:');
    runMigrations(db);

    const now = Date.now();
    db.prepare(
      'INSERT INTO users (id, username, password_hash, created_at, last_login_at) VALUES (?, ?, ?, ?, ?)'
    ).run('user-1', 'farmer_one', 'hashed-password', now, null);

    expect(() => {
      db.prepare('INSERT INTO wallets (user_id, coins) VALUES (?, ?)').run('user-1', -1);
    }).toThrow();
  });

  it('egzekwuje klucze obce oraz unikalność (farm_id, idx) i username bez rozróżniania wielkości liter', () => {
    db = openDatabase(':memory:');
    runMigrations(db);

    const now = Date.now();
    db.prepare(
      'INSERT INTO users (id, username, password_hash, created_at, last_login_at) VALUES (?, ?, ?, ?, ?)'
    ).run('user-1', 'Alice', 'hash-1', now, null);

    expect(() => {
      db.prepare(
        'INSERT INTO users (id, username, password_hash, created_at, last_login_at) VALUES (?, ?, ?, ?, ?)'
      ).run('user-2', 'alice', 'hash-2', now, null);
    }).toThrow();

    expect(() => {
      db.prepare('INSERT INTO wallets (user_id, coins) VALUES (?, ?)').run('missing-user', 100);
    }).toThrow();

    db.prepare(
      'INSERT INTO farms (id, owner_id, type, expansion_level, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run('farm-1', 'user-1', 'summer', 0, now);

    db.prepare(
      'INSERT INTO plots (id, farm_id, idx, crop_id, stage, stage_ready_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('farm-1:0', 'farm-1', 0, null, 0, null);

    expect(() => {
      db.prepare(
        'INSERT INTO plots (id, farm_id, idx, crop_id, stage, stage_ready_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run('farm-1:0-dup', 'farm-1', 0, null, 0, null);
    }).toThrow();
  });
});