import { afterEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth/password.js';
import { openDatabase, type SqliteDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { adjustInventoryItem, getEconomyState } from '../src/db/repositories/farmRepo.js';
import { createUserWithFarm } from '../src/db/repositories/usersRepo.js';
import { loadGameData } from '../src/game/data.js';
import { createShopService } from '../src/game/shopService.js';

function getLedgerSum(db: SqliteDatabase, userId: string): number {
  const row = db
    .prepare<[string], { total: number | null }>(
      'SELECT SUM(delta) AS total FROM ledger WHERE user_id = ?'
    )
    .get(userId);
  return row?.total ?? 0;
}

function getLedgerCount(db: SqliteDatabase, userId: string): number {
  const row = db
    .prepare<[string], { cnt: number }>('SELECT COUNT(*) AS cnt FROM ledger WHERE user_id = ?')
    .get(userId);
  return row?.cnt ?? 0;
}

describe('shopService (kupno, sprzedaż, walidacja, atomowość i ledger)', () => {
  let db: SqliteDatabase | null = null;
  const gameData = loadGameData();

  async function setup() {
    db = openDatabase(':memory:');
    runMigrations(db);
    const hash = await hashPassword('password123');
    const user = createUserWithFarm(db, { username: 'ShopFarmer', passwordHash: hash, now: 1000 });
    const service = createShopService(db, { gameData, now: () => 2000 });
    return { user, service };
  }

  afterEach(() => {
    if (db) {
      db.close();
      db = null;
    }
  });

  it('wykonuje poprawne kupno nasion i sprzedaż plonów, a suma ledger równa się saldu', async () => {
    const { user, service } = await setup();

    // Start: 100 monet, 5 seed_carrot (ledger: 100)
    const bought = service.buy(user.userId, 'seed_carrot', 2);
    expect(bought.ok).toBe(true);
    if (!bought.ok) return;
    expect(bought.value.coins).toBe(80);
    expect(bought.value.inventory.seed_carrot).toBe(7);

    // Dodaj plon do ekwipunku i sprzedaj
    expect(adjustInventoryItem(db!, user.userId, 'carrot', 4)).toBe(true);
    const sold = service.sell(user.userId, 'carrot', 3);
    expect(sold.ok).toBe(true);
    if (!sold.ok) return;
    expect(sold.value.coins).toBe(104);
    expect(sold.value.inventory.carrot).toBe(1);

    const economy = getEconomyState(db!, user.userId);
    expect(getLedgerSum(db!, user.userId)).toBe(economy.coins);
  });

  it('odrzuca nieudane operacje bez zmiany bazy i bez wpisu w ledger', async () => {
    const { user, service } = await setup();
    const countBefore = getLedgerCount(db!, user.userId);
    const econBefore = getEconomyState(db!, user.userId);

    // Brak środków (seed_carrot = 10 * 99 = 990 > 100)
    expect(service.buy(user.userId, 'seed_carrot', 99)).toEqual({
      ok: false,
      code: 'NOT_ENOUGH_MONEY',
    });

    // Brak przedmiotów
    expect(service.sell(user.userId, 'carrot', 1)).toEqual({
      ok: false,
      code: 'NOT_ENOUGH_ITEMS',
    });

    // Nieznany przedmiot lub zła strona cenowa
    expect(service.buy(user.userId, 'unknown_item', 1)).toEqual({
      ok: false,
      code: 'UNKNOWN_ITEM',
    });
    expect(service.buy(user.userId, 'carrot', 1)).toEqual({
      ok: false,
      code: 'UNKNOWN_ITEM',
    });
    expect(service.sell(user.userId, 'seed_carrot', 1)).toEqual({
      ok: false,
      code: 'UNKNOWN_ITEM',
    });

    // Błędne qty
    for (const badQty of [0, -1, 1.5, 100, Number.NaN]) {
      expect(service.buy(user.userId, 'seed_carrot', badQty)).toEqual({
        ok: false,
        code: 'INVALID_PAYLOAD',
      });
      expect(service.sell(user.userId, 'carrot', badQty)).toEqual({
        ok: false,
        code: 'INVALID_PAYLOAD',
      });
    }

    expect(getLedgerCount(db!, user.userId)).toBe(countBefore);
    expect(getEconomyState(db!, user.userId)).toEqual(econBefore);
    expect(getLedgerSum(db!, user.userId)).toBe(econBefore.coins);
  });
});