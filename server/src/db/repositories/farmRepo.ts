import type { EconomyState, Inventory, PlotState } from '@shared/protocol';
import type { SqliteDatabase } from '../database.js';

export interface FarmRecord {
  id: string;
  ownerId: string;
  type: string;
  expansionLevel: number;
  createdAt: number;
}

export interface PlotOwnerRow {
  plot: PlotState;
  farmId: string;
  ownerId: string;
}

function mapPlotRow(row: {
  id: string;
  farm_id: string;
  idx: number;
  crop_id: string | null;
  stage: number;
  stage_ready_at: number | null;
}): PlotState {
  return {
    id: row.id,
    index: row.idx,
    cropId: row.crop_id,
    stage: row.stage,
    stageReadyAt: row.stage_ready_at,
  };
}

export function getFarmById(db: SqliteDatabase, farmId: string): FarmRecord | null {
  const row = db
    .prepare<
      [string],
      {
        id: string;
        owner_id: string;
        type: string;
        expansion_level: number;
        created_at: number;
      }
    >(
      `SELECT id, owner_id, type, expansion_level, created_at
       FROM farms
       WHERE id = ?`
    )
    .get(farmId);

  if (!row) return null;

  return {
    id: row.id,
    ownerId: row.owner_id,
    type: row.type,
    expansionLevel: row.expansion_level,
    createdAt: row.created_at,
  };
}

export function getFarmByOwner(db: SqliteDatabase, ownerId: string): FarmRecord | null {
  const row = db
    .prepare<
      [string],
      {
        id: string;
        owner_id: string;
        type: string;
        expansion_level: number;
        created_at: number;
      }
    >(
      `SELECT id, owner_id, type, expansion_level, created_at
       FROM farms
       WHERE owner_id = ?
       ORDER BY created_at ASC
       LIMIT 1`
    )
    .get(ownerId);

  if (!row) return null;

  return {
    id: row.id,
    ownerId: row.owner_id,
    type: row.type,
    expansionLevel: row.expansion_level,
    createdAt: row.created_at,
  };
}

export function getPlotsByFarmId(db: SqliteDatabase, farmId: string): PlotState[] {
  const rows = db
    .prepare<
      [string],
      {
        id: string;
        farm_id: string;
        idx: number;
        crop_id: string | null;
        stage: number;
        stage_ready_at: number | null;
      }
    >(
      `SELECT id, farm_id, idx, crop_id, stage, stage_ready_at
       FROM plots
       WHERE farm_id = ?
       ORDER BY idx ASC`
    )
    .all(farmId);

  return rows.map(mapPlotRow);
}

export function getPlotWithOwner(db: SqliteDatabase, plotId: string): PlotOwnerRow | null {
  const row = db
    .prepare<
      [string],
      {
        id: string;
        farm_id: string;
        idx: number;
        crop_id: string | null;
        stage: number;
        stage_ready_at: number | null;
        owner_id: string;
      }
    >(
      `SELECT p.id, p.farm_id, p.idx, p.crop_id, p.stage, p.stage_ready_at, f.owner_id
       FROM plots p
       INNER JOIN farms f ON f.id = p.farm_id
       WHERE p.id = ?`
    )
    .get(plotId);

  if (!row) return null;

  return {
    plot: mapPlotRow(row),
    farmId: row.farm_id,
    ownerId: row.owner_id,
  };
}

export function savePlot(db: SqliteDatabase, plot: PlotState): void {
  db.prepare(
    `UPDATE plots
     SET crop_id = ?, stage = ?, stage_ready_at = ?
     WHERE id = ?`
  ).run(plot.cropId, plot.stage, plot.stageReadyAt, plot.id);
}

export function getEconomyState(db: SqliteDatabase, userId: string): EconomyState {
  const walletRow = db
    .prepare<[string], { coins: number }>('SELECT coins FROM wallets WHERE user_id = ?')
    .get(userId);

  const inventoryRows = db
    .prepare<[string], { item_id: string; qty: number }>(
      'SELECT item_id, qty FROM inventory WHERE user_id = ?'
    )
    .all(userId);

  const inventory: Inventory = {};
  for (const row of inventoryRows) {
    if (row.qty > 0) {
      inventory[row.item_id] = row.qty;
    }
  }

  return {
    coins: walletRow ? walletRow.coins : 0,
    inventory,
  };
}

export function adjustCoins(db: SqliteDatabase, userId: string, delta: number): boolean {
  if (!Number.isInteger(delta) || delta === 0) {
    return false;
  }

  const walletRow = db
    .prepare<[string], { coins: number }>('SELECT coins FROM wallets WHERE user_id = ?')
    .get(userId);

  if (!walletRow) {
    return false;
  }

  const nextCoins = walletRow.coins + delta;
  if (nextCoins < 0) {
    return false;
  }

  db.prepare('UPDATE wallets SET coins = ? WHERE user_id = ?').run(nextCoins, userId);
  return true;
}

export function insertLedgerEntry(
  db: SqliteDatabase,
  params: {
    userId: string;
    delta: number;
    reason: string;
    ref: string | null;
    createdAt: number;
  }
): void {
  db.prepare(
    'INSERT INTO ledger (user_id, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(params.userId, params.delta, params.reason, params.ref, params.createdAt);
}

export function adjustInventoryItem(
  db: SqliteDatabase,
  userId: string,
  itemId: string,
  delta: number
): boolean {
  if (!Number.isInteger(delta) || delta === 0) {
    return false;
  }

  const currentRow = db
    .prepare<[string, string], { qty: number }>(
      'SELECT qty FROM inventory WHERE user_id = ? AND item_id = ?'
    )
    .get(userId, itemId);

  const currentQty = currentRow ? currentRow.qty : 0;
  const nextQty = currentQty + delta;

  if (nextQty < 0) {
    return false;
  }

  if (nextQty === 0) {
    db.prepare('DELETE FROM inventory WHERE user_id = ? AND item_id = ?').run(userId, itemId);
    return true;
  }

  if (currentRow) {
    db.prepare('UPDATE inventory SET qty = ? WHERE user_id = ? AND item_id = ?').run(
      nextQty,
      userId,
      itemId
    );
  } else {
    db.prepare('INSERT INTO inventory (user_id, item_id, qty) VALUES (?, ?, ?)').run(
      userId,
      itemId,
      nextQty
    );
  }

  return true;
}