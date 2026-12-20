import type { EconomyState } from '@shared/protocol';
import type { SqliteDatabase } from '../db/database.js';
import {
  adjustCoins,
  adjustInventoryItem,
  getEconomyState,
  insertLedgerEntry,
} from '../db/repositories/farmRepo.js';
import type { GameData } from './data.js';
import type { Result } from './result.js';

export interface ShopServiceOptions {
  gameData: GameData;
  now?: () => number;
}

export interface ShopService {
  buy: (userId: string, itemId: string, qty: number) => Result<EconomyState>;
  sell: (userId: string, itemId: string, qty: number) => Result<EconomyState>;
}

const MIN_QTY = 1;
const MAX_QTY = 99;

function isValidQty(qty: unknown): qty is number {
  return (
    typeof qty === 'number' &&
    Number.isInteger(qty) &&
    qty >= MIN_QTY &&
    qty <= MAX_QTY
  );
}

export function createShopService(
  db: SqliteDatabase,
  options: ShopServiceOptions
): ShopService {
  const { gameData } = options;
  const nowFn = options.now ?? (() => Date.now());

  function buy(userId: string, itemId: string, qty: number): Result<EconomyState> {
    if (typeof itemId !== 'string' || itemId.trim() === '' || !isValidQty(qty)) {
      return { ok: false, code: 'INVALID_PAYLOAD' };
    }

    const item = gameData.getItem(itemId);
    if (!item || item.buyPrice === null) {
      return { ok: false, code: 'UNKNOWN_ITEM' };
    }

    const totalCost = item.buyPrice * qty;
    const now = nowFn();

    return db.transaction((): Result<EconomyState> => {
      const coinsUpdated = adjustCoins(db, userId, -totalCost);
      if (!coinsUpdated) {
        return { ok: false, code: 'NOT_ENOUGH_MONEY' };
      }

      const inventoryUpdated = adjustInventoryItem(db, userId, item.id, qty);
      if (!inventoryUpdated) {
        throw new Error('Nie udało się zaktualizować ekwipunku przy zakupie');
      }

      insertLedgerEntry(db, {
        userId,
        delta: -totalCost,
        reason: 'shop_buy',
        ref: `${item.id}:${qty}`,
        createdAt: now,
      });

      return {
        ok: true,
        value: getEconomyState(db, userId),
      };
    })();
  }

  function sell(userId: string, itemId: string, qty: number): Result<EconomyState> {
    if (typeof itemId !== 'string' || itemId.trim() === '' || !isValidQty(qty)) {
      return { ok: false, code: 'INVALID_PAYLOAD' };
    }

    const item = gameData.getItem(itemId);
    if (!item || item.sellPrice === null) {
      return { ok: false, code: 'UNKNOWN_ITEM' };
    }

    const totalRevenue = item.sellPrice * qty;
    const now = nowFn();

    return db.transaction((): Result<EconomyState> => {
      const inventoryUpdated = adjustInventoryItem(db, userId, item.id, -qty);
      if (!inventoryUpdated) {
        return { ok: false, code: 'NOT_ENOUGH_ITEMS' };
      }

      const coinsUpdated = adjustCoins(db, userId, totalRevenue);
      if (!coinsUpdated) {
        throw new Error('Nie udało się zaktualizować salda przy sprzedaży');
      }

      insertLedgerEntry(db, {
        userId,
        delta: totalRevenue,
        reason: 'shop_sell',
        ref: `${item.id}:${qty}`,
        createdAt: now,
      });

      return {
        ok: true,
        value: getEconomyState(db, userId),
      };
    })();
  }

  return { buy, sell };
}