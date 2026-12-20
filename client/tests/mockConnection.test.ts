import { describe, expect, it, vi } from 'vitest';
import {
  STARTING_COINS,
  STARTING_INVENTORY,
  STARTING_PLOT_COUNT,
} from '@shared/constants';
import type { CropDef } from '@shared/data-types';
import type { ActionError, PlotState } from '@shared/protocol';
import cropsData from '@shared/data/crops.json';
import { MockConnection } from '../src/net/MockConnection';

const carrotCrop = (cropsData as CropDef[]).find((c) => c.id === 'carrot')!;

async function expectActionError(
  promise: Promise<unknown>,
  expectedCode: ActionError['code']
): Promise<void> {
  try {
    await promise;
    expect.fail(`Oczekiwano błędu ${expectedCode}`);
  } catch (err) {
    expect((err as ActionError).code).toBe(expectedCode);
  }
}

describe('MockConnection', () => {
  it('zwraca dane startowe w getMe i joinRoom', async () => {
    let clock = 1_700_000_000_000;
    const conn = new MockConnection({ now: () => clock, timeScale: 60 });

    const me = await conn.getMe();
    expect(me.economy.coins).toBe(STARTING_COINS);
    expect(me.economy.inventory).toEqual(STARTING_INVENTORY);

    const room = await conn.joinRoom(me.homeFarmId);
    expect(room.serverTime).toBe(clock);
    expect(room.farm?.plots).toHaveLength(STARTING_PLOT_COUNT);
    expect(room.farm?.plots.every((p) => p.cropId === null)).toBe(true);
  });

  it('obsługuje pełny cykl: sadzenie -> podlewanie -> upływ czasu -> zbiór oraz emituje farm:update', async () => {
    let clock = 1_000_000;
    const timeScale = 60;
    const conn = new MockConnection({ now: () => clock, timeScale });

    const updates: PlotState[][] = [];
    const unsubscribe = conn.on('farm:update', (payload) => {
      updates.push(payload.plots);
    });

    const me = await conn.getMe();
    const room = await conn.joinRoom(me.homeFarmId);
    const plotId = room.farm!.plots[0].id;

    // 1. Sadzenie
    const planted = await conn.plant(plotId, 'carrot');
    expect(planted.plot.cropId).toBe('carrot');
    expect(planted.plot.stage).toBe(0);
    expect(planted.plot.stageReadyAt).toBeNull();
    expect(planted.economy.inventory.seed_carrot).toBe(4);
    expect(updates).toHaveLength(1);

    // 2. Podlewanie etapu 0
    const watered0 = await conn.water(plotId);
    const expectedStage0End = clock + carrotCrop.stageDurationsMs[0] / timeScale;
    expect(watered0.plot.stageReadyAt).toBe(expectedStage0End);

    // 3. Upływ czasu -> przejście na etap 1 (czeka na podlanie)
    clock = expectedStage0End + 1;
    const watered1 = await conn.water(plotId);
    expect(watered1.plot.stage).toBe(1);
    const expectedStage1End = clock + carrotCrop.stageDurationsMs[1] / timeScale;
    expect(watered1.plot.stageReadyAt).toBe(expectedStage1End);

    // 4. Upływ czasu -> przejście na etap 2 (czeka na podlanie)
    clock = expectedStage1End + 1;
    const watered2 = await conn.water(plotId);
    expect(watered2.plot.stage).toBe(2);
    const expectedStage2End = clock + carrotCrop.stageDurationsMs[2] / timeScale;
    expect(watered2.plot.stageReadyAt).toBe(expectedStage2End);

    // 5. Upływ czasu -> gotowe do zbioru
    clock = expectedStage2End + 1;
    const harvested = await conn.harvest(plotId);
    expect(harvested.plot.cropId).toBeNull();
    expect(harvested.plot.stage).toBe(0);
    expect(harvested.plot.stageReadyAt).toBeNull();
    expect(harvested.economy.inventory.carrot).toBe(carrotCrop.yieldQty);
    expect(updates.length).toBeGreaterThanOrEqual(5);

    unsubscribe();
    const updatesBefore = updates.length;
    await conn.plant(plotId, 'carrot');
    expect(updates.length).toBe(updatesBefore);
  });

  it('zwraca odpowiednie kody błędów dla wszystkich ścieżek niepoprawnych akcji', async () => {
    let clock = 2_000_000;
    const timeScale = 60;
    const conn = new MockConnection({ now: () => clock, timeScale });
    const me = await conn.getMe();
    const room = await conn.joinRoom(me.homeFarmId);
    const plotId = room.farm!.plots[0].id;

    // Podlewanie pustego pola -> PLOT_EMPTY
    await expectActionError(conn.water(plotId), 'PLOT_EMPTY');

    // Zbiór pustego pola -> PLOT_EMPTY
    await expectActionError(conn.harvest(plotId), 'PLOT_EMPTY');

    // Sadzenie na zajętym polu -> PLOT_OCCUPIED
    await conn.plant(plotId, 'carrot');
    await expectActionError(conn.plant(plotId, 'carrot'), 'PLOT_OCCUPIED');

    // Podlewanie pola, które już jest podlane -> INVALID_STATE
    await conn.water(plotId);
    await expectActionError(conn.water(plotId), 'INVALID_STATE');

    // Zbiór pola przed zakończeniem timera -> TIMER_NOT_READY
    await expectActionError(conn.harvest(plotId), 'TIMER_NOT_READY');

    // Zużycie wszystkich nasion marchwi i próba sadzenia -> NOT_ENOUGH_ITEMS
    for (let i = 1; i < STARTING_PLOT_COUNT; i++) {
      const id = room.farm!.plots[i].id;
      if ((me.economy.inventory.seed_carrot ?? 0) > 0) {
        await conn.plant(id, 'carrot').catch(() => undefined);
      }
    }
    // Wykorzystaj pozostałe nasiona na kolejnym polu lub sprawdź po wyczerpaniu
    const fresh = new MockConnection({ now: () => clock, timeScale });
    const freshMe = await fresh.getMe();
    const freshRoom = await fresh.joinRoom(freshMe.homeFarmId);
    for (let i = 0; i < STARTING_INVENTORY.seed_carrot; i++) {
      await fresh.plant(freshRoom.farm!.plots[i].id, 'carrot');
    }
    await expectActionError(
      fresh.plant(freshRoom.farm!.plots[STARTING_INVENTORY.seed_carrot].id, 'carrot'),
      'NOT_ENOUGH_ITEMS'
    );

    // Brak dostępu do cudzej farmy -> NO_PERMISSION
    await expectActionError(conn.joinRoom('farm:other-user'), 'NO_PERMISSION');

    // Nieznany pokój -> UNKNOWN_ROOM
    await expectActionError(conn.joinRoom('unknown:room' as never), 'UNKNOWN_ROOM');

    const spy = vi.fn();
    conn.on('room:snapshot', spy);
    expect(spy).not.toHaveBeenCalled();
  });
});