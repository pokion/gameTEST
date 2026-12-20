import { describe, expect, it } from 'vitest';
import type { CropDef, ItemDef } from '@shared/data-types';
import type { PlotState } from '@shared/protocol';
import { createGameDataFromRaw, loadGameData } from '../src/game/data.js';
import {
  getPlotView,
  harvestPlot,
  normalizePlot,
  plantPlot,
  waterPlot,
} from '../src/game/plots.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function makeEmptyPlot(index = 0): PlotState {
  return {
    id: `farm-1:${index}`,
    index,
    cropId: null,
    stage: 0,
    stageReadyAt: null,
  };
}

describe('logika upraw (server/src/game/plots.ts)', () => {
  const data = loadGameData();
  const carrot = data.getCrop('carrot')!;

  it('wykonuje pełny cykl: sadzenie, podlewanie, wzrost, zbiór, puste pole', () => {
    const t0 = 1_700_000_000_000;
    const initial = makeEmptyPlot(0);

    const planted = plantPlot(initial, carrot, t0);
    expect(planted.ok).toBe(true);
    if (!planted.ok) return;
    expect(planted.value).toEqual({
      id: 'farm-1:0',
      index: 0,
      cropId: 'carrot',
      stage: 0,
      stageReadyAt: null,
    });
    expect(getPlotView(planted.value, carrot, t0)).toEqual({
      stage: 0,
      status: 'needs_water',
    });

    // Etap 0 -> podlanie
    const w0 = waterPlot(planted.value, carrot, t0, 1);
    expect(w0.ok).toBe(true);
    if (!w0.ok) return;
    expect(w0.value.stageReadyAt).toBe(t0 + carrot.stageDurationsMs[0]);
    expect(getPlotView(w0.value, carrot, t0 + 1000)).toEqual({
      stage: 0,
      status: 'growing',
    });

    // Koniec etapu 0 -> przejście do etapu 1 (czeka na wodę)
    const t1 = t0 + carrot.stageDurationsMs[0];
    const n1 = normalizePlot(w0.value, carrot, t1);
    expect(n1).toEqual({
      id: 'farm-1:0',
      index: 0,
      cropId: 'carrot',
      stage: 1,
      stageReadyAt: null,
    });

    // Etap 1 -> podlanie i wzrost
    const w1 = waterPlot(n1, carrot, t1, 1);
    expect(w1.ok).toBe(true);
    if (!w1.ok) return;
    const t2 = t1 + carrot.stageDurationsMs[1];

    // Etap 2 (ostatni) -> podlanie i wzrost
    const n2 = normalizePlot(w1.value, carrot, t2);
    const w2 = waterPlot(n2, carrot, t2, 1);
    expect(w2.ok).toBe(true);
    if (!w2.ok) return;
    const t3 = t2 + carrot.stageDurationsMs[2];

    expect(getPlotView(w2.value, carrot, t3)).toEqual({
      stage: 2,
      status: 'ready',
    });

    // Zbiór
    const harvested = harvestPlot(w2.value, carrot, t3);
    expect(harvested.ok).toBe(true);
    if (!harvested.ok) return;
    expect(harvested.value.yield).toEqual({
      itemId: carrot.yieldItemId,
      qty: carrot.yieldQty,
    });
    expect(harvested.value.plot).toEqual(initial);
  });

  it('przed upływem czasu zwraca growing, po upływie needs_water z kolejnym etapem', () => {
    const t0 = 1_700_000_000_000;
    const growingPlot: PlotState = {
      id: 'farm-1:0',
      index: 0,
      cropId: 'carrot',
      stage: 0,
      stageReadyAt: t0 + carrot.stageDurationsMs[0],
    };

    expect(getPlotView(growingPlot, carrot, t0 + carrot.stageDurationsMs[0] - 1)).toEqual({
      stage: 0,
      status: 'growing',
    });

    const afterStage = normalizePlot(growingPlot, carrot, t0 + carrot.stageDurationsMs[0]);
    expect(afterStage).toEqual({
      id: 'farm-1:0',
      index: 0,
      cropId: 'carrot',
      stage: 1,
      stageReadyAt: null,
    });
  });

  it('nie karze za nieobecność: po 100 dniach od podlania etapu 0 pole jest na etapie 1 w needs_water', () => {
    const t0 = 1_700_000_000_000;
    const planted = plantPlot(makeEmptyPlot(0), carrot, t0);
    if (!planted.ok) throw new Error('Expected plantPlot ok');

    const watered = waterPlot(planted.value, carrot, t0, 1);
    if (!watered.ok) throw new Error('Expected waterPlot ok');

    const after100Days = t0 + 100 * DAY_MS;
    const view = getPlotView(watered.value, carrot, after100Days);
    expect(view).toEqual({
      stage: 1,
      status: 'needs_water',
    });

    const normalized = normalizePlot(watered.value, carrot, after100Days);
    expect(normalized.stage).toBe(1);
    expect(normalized.stageReadyAt).toBeNull();
  });

  it('po ostatnim etapie i upływie czasu zwraca ready, a opóźniony zbiór daje ten sam plon', () => {
    const t0 = 1_700_000_000_000;
    const lastStageReadyAt = t0 + carrot.stageDurationsMs[2];
    const plotAtLastStage: PlotState = {
      id: 'farm-1:0',
      index: 0,
      cropId: 'carrot',
      stage: carrot.stages - 1,
      stageReadyAt: lastStageReadyAt,
    };

    const delayedNow = lastStageReadyAt + 30 * DAY_MS;
    expect(getPlotView(plotAtLastStage, carrot, delayedNow)).toEqual({
      stage: carrot.stages - 1,
      status: 'ready',
    });

    const normalized = normalizePlot(plotAtLastStage, carrot, delayedNow);
    expect(normalized).toEqual(plotAtLastStage);

    const harvested = harvestPlot(plotAtLastStage, carrot, delayedNow);
    expect(harvested.ok).toBe(true);
    if (!harvested.ok) return;
    expect(harvested.value.yield).toEqual({
      itemId: carrot.yieldItemId,
      qty: carrot.yieldQty,
    });
    expect(harvested.value.plot.cropId).toBeNull();
  });

  it('timeScale = 2 skraca czasy podlewania o połowę', () => {
    const t0 = 1_700_000_000_000;
    const planted = plantPlot(makeEmptyPlot(0), carrot, t0);
    if (!planted.ok) throw new Error('Expected plantPlot ok');

    const watered = waterPlot(planted.value, carrot, t0, 2);
    expect(watered.ok).toBe(true);
    if (!watered.ok) return;

    const expectedDuration = Math.round(carrot.stageDurationsMs[0] / 2);
    expect(watered.value.stageReadyAt).toBe(t0 + expectedDuration);
  });

  it('zwraca poprawne kody błędów dla wszystkich ścieżek', () => {
    const t0 = 1_700_000_000_000;
    const empty = makeEmptyPlot(0);

    // PLOT_EMPTY przy podlewaniu i zbiorze
    expect(waterPlot(empty, carrot, t0, 1)).toEqual({ ok: false, code: 'PLOT_EMPTY' });
    expect(harvestPlot(empty, carrot, t0)).toEqual({ ok: false, code: 'PLOT_EMPTY' });

    // PLOT_OCCUPIED przy sadzeniu na zajętym polu
    const planted = plantPlot(empty, carrot, t0);
    if (!planted.ok) throw new Error('Expected plantPlot ok');
    expect(plantPlot(planted.value, carrot, t0)).toEqual({ ok: false, code: 'PLOT_OCCUPIED' });

    // INVALID_STATE przy podlewaniu rosnącej rośliny
    const watered = waterPlot(planted.value, carrot, t0, 1);
    if (!watered.ok) throw new Error('Expected waterPlot ok');
    expect(waterPlot(watered.value, carrot, t0 + 100, 1)).toEqual({
      ok: false,
      code: 'INVALID_STATE',
    });

    // TIMER_NOT_READY przy próbie zbioru przed gotowością
    expect(harvestPlot(watered.value, carrot, t0 + 100)).toEqual({
      ok: false,
      code: 'TIMER_NOT_READY',
    });
  });

  it('waliduje dane w data.ts i rzuca czytelny błąd przy złej definicji rośliny', () => {
    const items: ItemDef[] = [
      { id: 'seed_x', name: 'Nasiona X', buyPrice: 10, sellPrice: null },
      { id: 'x', name: 'X', buyPrice: null, sellPrice: 5 },
    ];
    const invalidCrops: CropDef[] = [
      {
        id: 'x',
        name: 'X',
        seedItemId: 'seed_x',
        yieldItemId: 'x',
        yieldQty: 2,
        stages: 3,
        stageDurationsMs: [1000, 1000], // zła długość
      },
    ];

    expect(() => createGameDataFromRaw(items, invalidCrops)).toThrow(/stageDurationsMs/);
  });

  it('nie mutuje wejściowych obiektów PlotState', () => {
    const t0 = 1_700_000_000_000;
    const originalEmpty = makeEmptyPlot(2);
    const snapshotEmpty = structuredClone(originalEmpty);

    plantPlot(originalEmpty, carrot, t0);
    expect(originalEmpty).toEqual(snapshotEmpty);

    const growing: PlotState = {
      id: 'farm-1:2',
      index: 2,
      cropId: 'carrot',
      stage: 0,
      stageReadyAt: t0 + carrot.stageDurationsMs[0],
    };
    const snapshotGrowing = structuredClone(growing);

    normalizePlot(growing, carrot, t0 + carrot.stageDurationsMs[0]);
    waterPlot(growing, carrot, t0, 1);
    harvestPlot(growing, carrot, t0);
    expect(growing).toEqual(snapshotGrowing);
  });
});