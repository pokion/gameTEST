import { describe, expect, it, vi } from 'vitest';
import {
  STARTING_COINS,
  STARTING_INVENTORY,
  STARTING_PLOT_COUNT,
} from '@shared/constants';
import type { CropDef } from '@shared/data-types';
import { getPlotCenter } from '@shared/farm-layout';
import { derivePlotStatus } from '@shared/plot-logic';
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

function moveNearPlot(
  conn: MockConnection,
  plotIndex: number,
  getNow: () => number,
  setNow: (next: number) => void
): void {
  const center = getPlotCenter(plotIndex);
  conn.moveTo(center, 0);

  for (let i = 0; i < 40; i++) {
    setNow(getNow() + 250);
    conn.stepSimulation(250, getNow());
  }
}

describe('MockConnection', () => {
  it('zwraca dane startowe w getMe i joinRoom', async () => {
    const clock = 1_700_000_000_000;
    const conn = new MockConnection({
      now: () => clock,
      timeScale: 60,
      autoStartTick: false,
    });

    const me = await conn.getMe();
    expect(me.economy.coins).toBe(STARTING_COINS);
    expect(me.economy.inventory).toEqual(STARTING_INVENTORY);

    const room = await conn.joinRoom(me.homeFarmId);
    expect(room.serverTime).toBe(clock);
    expect(room.farm?.plots).toHaveLength(STARTING_PLOT_COUNT);
    expect(room.farm?.plots.every((p) => p.cropId === null)).toBe(true);
  });

  it('obsługuje pełny cykl: sadzenie -> podlewanie -> upływ czasu -> kolejne podlewania -> zbiór', async () => {
    let clock = 1_000_000;
    const timeScale = 60;
    const conn = new MockConnection({
      now: () => clock,
      timeScale,
      autoStartTick: false,
    });

    const updates: PlotState[][] = [];
    const unsubscribe = conn.on('farm:update', (payload) => {
      updates.push(payload.plots);
    });

    const me = await conn.getMe();
    const room = await conn.joinRoom(me.homeFarmId);
    const plotId = room.farm!.plots[0].id;

    moveNearPlot(conn, 0, () => clock, (next) => {
      clock = next;
    });

    // 1. Sadzenie
    const planted = await conn.plant(plotId, 'carrot');
    expect(planted.plot.cropId).toBe('carrot');
    expect(planted.plot.stage).toBe(0);
    expect(planted.plot.stageReadyAt).toBeNull();
    expect(planted.economy.inventory.seed_carrot).toBe(
      STARTING_INVENTORY.seed_carrot - 1
    );
    expect(updates).toHaveLength(1);

    // 2. Podlewanie etapu 0
    const watered0 = await conn.water(plotId);
    const expectedStage0End = clock + carrotCrop.stageDurationsMs[0] / timeScale;
    expect(watered0.plot.stageReadyAt).toBe(expectedStage0End);

    // 3. Upływ czasu -> etap 1 (czeka na podlanie) -> podlanie etapu 1
    clock = expectedStage0End + 1;
    const watered1 = await conn.water(plotId);
    expect(watered1.plot.stage).toBe(1);
    const expectedStage1End = clock + carrotCrop.stageDurationsMs[1] / timeScale;
    expect(watered1.plot.stageReadyAt).toBe(expectedStage1End);

    // 4. Upływ czasu -> etap 2 (czeka na podlanie) -> podlanie etapu 2
    clock = expectedStage1End + 1;
    const watered2 = await conn.water(plotId);
    expect(watered2.plot.stage).toBe(2);
    const expectedStage2End = clock + carrotCrop.stageDurationsMs[2] / timeScale;
    expect(watered2.plot.stageReadyAt).toBe(expectedStage2End);

    // 5. Upływ czasu -> gotowe do zbioru -> zbiór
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

  it('stosuje regułę nieobecności: po 100 dniach od podlania etapu 0 pole jest na etapie 1 i wymaga podlania', async () => {
    let clock = 1_700_000_000_000;
    const timeScale = 60;
    const conn = new MockConnection({
      now: () => clock,
      timeScale,
      autoStartTick: false,
    });

    const me = await conn.getMe();
    const room = await conn.joinRoom(me.homeFarmId);
    const plotId = room.farm!.plots[0].id;

    moveNearPlot(conn, 0, () => clock, (next) => {
      clock = next;
    });

    await conn.plant(plotId, 'carrot');
    await conn.water(plotId);

    const hundredDaysMs = 100 * 24 * 60 * 60 * 1000;
    clock += hundredDaysMs;

    const afterAbsence = await conn.joinRoom(me.homeFarmId);
    const plot = afterAbsence.farm!.plots[0];
    expect(plot.stage).toBe(1);
    expect(plot.stageReadyAt).toBeNull();
    expect(derivePlotStatus(plot, carrotCrop, clock)).toEqual({
      stage: 1,
      status: 'needs_water',
    });

    // Zbiór na tym etapie nie jest możliwy (TIMER_NOT_READY), ale podlanie już tak
    await expectActionError(conn.harvest(plotId), 'TIMER_NOT_READY');
    const wateredAgain = await conn.water(plotId);
    expect(wateredAgain.plot.stage).toBe(1);
    expect(wateredAgain.plot.stageReadyAt).toBe(
      clock + carrotCrop.stageDurationsMs[1] / timeScale
    );
  });

  it('zwraca wszystkie wymagane kody błędów akcji', async () => {
    let clock = 2_000_000;
    const timeScale = 60;
    const conn = new MockConnection({
      now: () => clock,
      timeScale,
      autoStartTick: false,
    });

    const me = await conn.getMe();
    const room = await conn.joinRoom(me.homeFarmId);
    const plots = room.farm!.plots;

    // Przed podejściem do pola -> TOO_FAR
    await expectActionError(conn.plant(plots[0].id, 'carrot'), 'TOO_FAR');

    moveNearPlot(conn, 0, () => clock, (next) => {
      clock = next;
    });

    // PLOT_EMPTY przy podlewaniu i zbiorze pustego pola
    await expectActionError(conn.water(plots[0].id), 'PLOT_EMPTY');
    await expectActionError(conn.harvest(plots[0].id), 'PLOT_EMPTY');

    // UNKNOWN_ITEM przy sadzeniu nieznanej rośliny
    await expectActionError(
      conn.plant(plots[0].id, 'nonexistent_crop'),
      'UNKNOWN_ITEM'
    );

    // Sadzenie na zajętym polu -> PLOT_OCCUPIED
    await conn.plant(plots[0].id, 'carrot');
    await expectActionError(conn.plant(plots[0].id, 'carrot'), 'PLOT_OCCUPIED');

    // INVALID_STATE przy podlewaniu pola, które już jest podlane (czeka na timer)
    await conn.water(plots[0].id);
    await expectActionError(conn.water(plots[0].id), 'INVALID_STATE');

    // TIMER_NOT_READY przy zbiorze przed końcem timera
    await expectActionError(conn.harvest(plots[0].id), 'TIMER_NOT_READY');

    // NOT_ENOUGH_ITEMS po wyczerpaniu nasion startowych
    const seedCount = STARTING_INVENTORY.seed_carrot ?? 0;
    for (let i = 1; i < seedCount; i++) {
      moveNearPlot(conn, i, () => clock, (next) => {
        clock = next;
      });
      await conn.plant(plots[i].id, 'carrot');
    }
    moveNearPlot(conn, seedCount, () => clock, (next) => {
      clock = next;
    });
    const nextEmptyPlot = plots[seedCount];
    await expectActionError(
      conn.plant(nextEmptyPlot.id, 'carrot'),
      'NOT_ENOUGH_ITEMS'
    );

    const spy = vi.fn();
    conn.on('room:snapshot', spy);
    expect(spy).not.toHaveBeenCalled();
  });
});