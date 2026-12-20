import { afterEach, describe, expect, it } from 'vitest';
import { FARM_SPAWN } from '@shared/constants';
import { getPlotCenter } from '@shared/farm-layout';
import { hashPassword } from '../src/auth/password.js';
import { openDatabase, type SqliteDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import {
  adjustInventoryItem,
  getEconomyState,
  getFarmByOwner,
} from '../src/db/repositories/farmRepo.js';
import { createUserWithFarm } from '../src/db/repositories/usersRepo.js';
import { loadGameData } from '../src/game/data.js';
import { createFarmService } from '../src/game/farmService.js';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('farmService (logika zapisu, zasięg i transakcje)', () => {
  let db: SqliteDatabase | null = null;
  const gameData = loadGameData();
  const carrot = gameData.getCrop('carrot')!;

  async function setupDb() {
    db = openDatabase(':memory:');
    runMigrations(db);
    const hash = await hashPassword('password123');
    const u1 = createUserWithFarm(db, { username: 'Farmer1', passwordHash: hash, now: 1000 });
    const u2 = createUserWithFarm(db, { username: 'Farmer2', passwordHash: hash, now: 1000 });
    const farm1 = getFarmByOwner(db, u1.userId)!;
    const farm2 = getFarmByOwner(db, u2.userId)!;
    return { u1, u2, farm1, farm2 };
  }

  afterEach(() => {
    if (db) {
      db.close();
      db = null;
    }
  });

  it('wykonuje pełny cykl sadzenia, podlewania i zbioru przy polu oraz aktualizuje ekwipunek', async () => {
    const { u1, farm1 } = await setupDb();
    let currentTime = 1_700_000_000_000;
    const service = createFarmService(db!, {
      now: () => currentTime,
      timeScale: 1,
      gameData,
    });

    const plotId = `${farm1.id}:0`;
    const plotPos = getPlotCenter(0);

    const planted = service.plant(u1.userId, plotId, 'carrot', plotPos);
    expect(planted.ok).toBe(true);
    if (!planted.ok) return;
    expect(planted.value.economy.inventory.seed_carrot).toBe(4);

    // Etap 0
    const w0 = service.water(u1.userId, plotId, plotPos);
    expect(w0.ok).toBe(true);
    currentTime += carrot.stageDurationsMs[0]!;

    // Etap 1
    const w1 = service.water(u1.userId, plotId, plotPos);
    expect(w1.ok).toBe(true);
    currentTime += carrot.stageDurationsMs[1]!;

    // Etap 2 (ostatni)
    const w2 = service.water(u1.userId, plotId, plotPos);
    expect(w2.ok).toBe(true);
    currentTime += carrot.stageDurationsMs[2]!;

    const harvested = service.harvest(u1.userId, plotId, plotPos);
    expect(harvested.ok).toBe(true);
    if (!harvested.ok) return;

    expect(harvested.value.plot.cropId).toBeNull();
    expect(harvested.value.economy.inventory.carrot).toBe(carrot.yieldQty);
    expect(harvested.value.economy.inventory.seed_carrot).toBe(4);
  });

  it('zwraca TOO_FAR gdy gracz stoi zbyt daleko od pola', async () => {
    const { u1, farm1 } = await setupDb();
    const service = createFarmService(db!, {
      now: () => 1_700_000_000_000,
      timeScale: 1,
      gameData,
    });

    const plotId = `${farm1.id}:0`;
    const farPos = { x: 0, y: 540 };
    const res = service.plant(u1.userId, plotId, 'carrot', farPos);
    expect(res).toEqual({ ok: false, code: 'TOO_FAR' });
  });

  it('reguła nieobecności: 100 dni bez podlewania nie daje gotowej rośliny', async () => {
    const { u1, farm1 } = await setupDb();
    let currentTime = 1_700_000_000_000;
    const service = createFarmService(db!, {
      now: () => currentTime,
      timeScale: 1,
      gameData,
    });

    const plotId = `${farm1.id}:0`;
    const plotPos = getPlotCenter(0);
    service.plant(u1.userId, plotId, 'carrot', plotPos);
    service.water(u1.userId, plotId, plotPos);

    currentTime += 100 * DAY_MS;
    const harvested = service.harvest(u1.userId, plotId, plotPos);
    expect(harvested.ok).toBe(false);
    if (!harvested.ok) {
      expect(harvested.code).toBe('TIMER_NOT_READY');
    }
  });

  it('zwraca błędy dla braku nasion, zajętego pola, cudzego pola i nieznanych identyfikatorów', async () => {
    const { u1, u2, farm1, farm2 } = await setupDb();
    const service = createFarmService(db!, {
      now: () => 1_700_000_000_000,
      timeScale: 1,
      gameData,
    });

    const plot1 = `${farm1.id}:0`;
    const plot2 = `${farm2.id}:0`;
    const plot1Pos = getPlotCenter(0);
    const plot2Pos = getPlotCenter(0);

    // Cudze pole
    expect(service.plant(u2.userId, plot1, 'carrot', plot1Pos)).toEqual({
      ok: false,
      code: 'NO_PERMISSION',
    });
    expect(service.water(u2.userId, plot1, plot1Pos)).toEqual({
      ok: false,
      code: 'NO_PERMISSION',
    });
    expect(service.harvest(u2.userId, plot1, plot1Pos)).toEqual({
      ok: false,
      code: 'NO_PERMISSION',
    });

    // Nieznane pole i roślina
    expect(service.plant(u1.userId, `${farm1.id}:999`, 'carrot', FARM_SPAWN)).toEqual({
      ok: false,
      code: 'INVALID_PAYLOAD',
    });
    expect(service.plant(u1.userId, plot1, 'unknown_crop', plot1Pos)).toEqual({
      ok: false,
      code: 'UNKNOWN_ITEM',
    });

    // Zajęte pole
    expect(service.plant(u1.userId, plot1, 'carrot', plot1Pos).ok).toBe(true);
    expect(service.plant(u1.userId, plot1, 'carrot', plot1Pos)).toEqual({
      ok: false,
      code: 'PLOT_OCCUPIED',
    });

    // Brak nasion
    expect(service.plant(u2.userId, plot2, 'potato', plot2Pos)).toEqual({
      ok: false,
      code: 'NOT_ENOUGH_ITEMS',
    });
  });

  it('usuwa wiersz ekwipunku przy ilości 0 i nie pozwala zejść poniżej zera', async () => {
    const { u1 } = await setupDb();
    expect(adjustInventoryItem(db!, u1.userId, 'seed_carrot', -5)).toBe(true);
    expect(getEconomyState(db!, u1.userId).inventory.seed_carrot).toBeUndefined();
    expect(adjustInventoryItem(db!, u1.userId, 'seed_carrot', -1)).toBe(false);
  });
});