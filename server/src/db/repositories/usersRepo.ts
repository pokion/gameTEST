import crypto from 'node:crypto';
import {
  STARTING_COINS,
  STARTING_INVENTORY,
  STARTING_PLOT_COUNT,
} from '@shared/constants';
import type { EconomyState, Inventory } from '@shared/protocol';
import type { SqliteDatabase } from '../database.js';

export interface UserRecord {
  id: string;
  username: string;
  passwordHash: string;
  createdAt: number;
  lastLoginAt: number | null;
}

export interface UserProfile {
  userId: string;
  username: string;
  homeFarmId: string;
  economy: EconomyState;
}

export class UsernameTakenError extends Error {
  constructor() {
    super('Nazwa użytkownika jest już zajęta');
    this.name = 'UsernameTakenError';
  }
}

function isUniqueConstraintError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  return code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY' || code === 'SQLITE_CONSTRAINT';
}

export function createUserWithFarm(
  db: SqliteDatabase,
  params: { username: string; passwordHash: string; now?: number }
): { userId: string; username: string; homeFarmId: string } {
  const now = params.now ?? Date.now();
  const userId = crypto.randomUUID();
  const farmId = crypto.randomUUID();

  const insertUser = db.prepare(
    'INSERT INTO users (id, username, password_hash, created_at, last_login_at) VALUES (?, ?, ?, ?, ?)'
  );
  const insertWallet = db.prepare(
    'INSERT INTO wallets (user_id, coins) VALUES (?, ?)'
  );
  const insertLedger = db.prepare(
    'INSERT INTO ledger (user_id, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  const insertInventory = db.prepare(
    'INSERT INTO inventory (user_id, item_id, qty) VALUES (?, ?, ?)'
  );
  const insertFarm = db.prepare(
    'INSERT INTO farms (id, owner_id, type, expansion_level, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  const insertPlot = db.prepare(
    'INSERT INTO plots (id, farm_id, idx, crop_id, stage, stage_ready_at) VALUES (?, ?, ?, ?, ?, ?)'
  );

  const tx = db.transaction(() => {
    insertUser.run(userId, params.username, params.passwordHash, now, null);
    insertWallet.run(userId, STARTING_COINS);
    insertLedger.run(userId, STARTING_COINS, 'starting_balance', userId, now);

    for (const [itemId, qty] of Object.entries(STARTING_INVENTORY)) {
      if (qty > 0) {
        insertInventory.run(userId, itemId, qty);
      }
    }

    insertFarm.run(farmId, userId, 'summer', 0, now);

    for (let index = 0; index < STARTING_PLOT_COUNT; index += 1) {
      const plotId = `${farmId}:${index}`;
      insertPlot.run(plotId, farmId, index, null, 0, null);
    }
  });

  try {
    tx();
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new UsernameTakenError();
    }
    throw err;
  }

  return {
    userId,
    username: params.username,
    homeFarmId: farmId,
  };
}

export function findUserByUsername(db: SqliteDatabase, username: string): UserRecord | null {
  const row = db
    .prepare<
      [string],
      {
        id: string;
        username: string;
        password_hash: string;
        created_at: number;
        last_login_at: number | null;
      }
    >(
      `SELECT id, username, password_hash, created_at, last_login_at
       FROM users
       WHERE username = ? COLLATE NOCASE`
    )
    .get(username);

  if (!row) return null;

  return {
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  };
}

export function updateLastLoginAt(db: SqliteDatabase, userId: string, now: number = Date.now()): void {
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, userId);
}

export function getUserProfile(db: SqliteDatabase, userId: string): UserProfile | null {
  const userRow = db
    .prepare<[string], { id: string; username: string }>(
      'SELECT id, username FROM users WHERE id = ?'
    )
    .get(userId);

  if (!userRow) return null;

  const farmRow = db
    .prepare<[string], { id: string }>(
      'SELECT id FROM farms WHERE owner_id = ? ORDER BY created_at ASC LIMIT 1'
    )
    .get(userId);

  if (!farmRow) return null;

  const walletRow = db
    .prepare<[string], { coins: number }>(
      'SELECT coins FROM wallets WHERE user_id = ?'
    )
    .get(userId);

  const inventoryRows = db
    .prepare<[string], { item_id: string; qty: number }>(
      'SELECT item_id, qty FROM inventory WHERE user_id = ?'
    )
    .all(userId);

  const inventory: Inventory = {};
  for (const item of inventoryRows) {
    inventory[item.item_id] = item.qty;
  }

  return {
    userId: userRow.id,
    username: userRow.username,
    homeFarmId: farmRow.id,
    economy: {
      coins: walletRow ? walletRow.coins : 0,
      inventory,
    },
  };
}