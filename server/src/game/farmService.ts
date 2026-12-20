import { INTERACT_RANGE_TOLERANCE } from '@shared/constants';
import { isInInteractRange } from '@shared/farm-layout';
import type { EconomyState, PlotState, Vec2 } from '@shared/protocol';
import type { SqliteDatabase } from '../db/database.js';
import {
  adjustInventoryItem,
  getEconomyState,
  getPlotWithOwner,
  savePlot,
} from '../db/repositories/farmRepo.js';
import type { GameData } from './data.js';
import { harvestPlot, plantPlot, waterPlot } from './plots.js';
import type { Result } from './result.js';

export interface FarmServiceOptions {
  now?: () => number;
  timeScale?: number;
  gameData: GameData;
}

export interface PlantActionResult {
  farmId: string;
  plot: PlotState;
  economy: EconomyState;
}

export interface WaterActionResult {
  farmId: string;
  plot: PlotState;
}

export interface HarvestActionResult {
  farmId: string;
  plot: PlotState;
  economy: EconomyState;
}

export interface FarmService {
  plant: (
    userId: string,
    plotId: string,
    cropId: string,
    playerPos: Vec2
  ) => Result<PlantActionResult>;
  water: (userId: string, plotId: string, playerPos: Vec2) => Result<WaterActionResult>;
  harvest: (userId: string, plotId: string, playerPos: Vec2) => Result<HarvestActionResult>;
}

const PLOT_ID_REGEX = /^[^:\s]+:\d+$/;

export function createFarmService(
  db: SqliteDatabase,
  options: FarmServiceOptions
): FarmService {
  const nowFn = options.now ?? (() => Date.now());
  const timeScale = options.timeScale ?? 1;
  const { gameData } = options;

  function plant(
    userId: string,
    plotId: string,
    cropId: string,
    playerPos: Vec2
  ): Result<PlantActionResult> {
    if (!PLOT_ID_REGEX.test(plotId)) {
      return { ok: false, code: 'INVALID_PAYLOAD' };
    }

    const crop = gameData.getCrop(cropId);
    if (!crop) {
      return { ok: false, code: 'UNKNOWN_ITEM' };
    }

    const now = nowFn();

    return db.transaction((): Result<PlantActionResult> => {
      const plotRow = getPlotWithOwner(db, plotId);
      if (!plotRow) {
        return { ok: false, code: 'INVALID_PAYLOAD' };
      }

      if (plotRow.ownerId !== userId) {
        return { ok: false, code: 'NO_PERMISSION' };
      }

      if (!isInInteractRange(playerPos, plotRow.plot.index, INTERACT_RANGE_TOLERANCE)) {
        return { ok: false, code: 'TOO_FAR' };
      }

      const planted = plantPlot(plotRow.plot, crop, now);
      if (!planted.ok) {
        return { ok: false, code: planted.code };
      }

      const consumed = adjustInventoryItem(db, userId, crop.seedItemId, -1);
      if (!consumed) {
        return { ok: false, code: 'NOT_ENOUGH_ITEMS' };
      }

      savePlot(db, planted.value);

      return {
        ok: true,
        value: {
          farmId: plotRow.farmId,
          plot: planted.value,
          economy: getEconomyState(db, userId),
        },
      };
    })();
  }

  function water(userId: string, plotId: string, playerPos: Vec2): Result<WaterActionResult> {
    if (!PLOT_ID_REGEX.test(plotId)) {
      return { ok: false, code: 'INVALID_PAYLOAD' };
    }

    const now = nowFn();

    return db.transaction((): Result<WaterActionResult> => {
      const plotRow = getPlotWithOwner(db, plotId);
      if (!plotRow) {
        return { ok: false, code: 'INVALID_PAYLOAD' };
      }

      if (plotRow.ownerId !== userId) {
        return { ok: false, code: 'NO_PERMISSION' };
      }

      if (!isInInteractRange(playerPos, plotRow.plot.index, INTERACT_RANGE_TOLERANCE)) {
        return { ok: false, code: 'TOO_FAR' };
      }

      const crop = plotRow.plot.cropId ? gameData.getCrop(plotRow.plot.cropId) : undefined;
      const watered = waterPlot(plotRow.plot, crop, now, timeScale);
      if (!watered.ok) {
        return { ok: false, code: watered.code };
      }

      savePlot(db, watered.value);

      return {
        ok: true,
        value: {
          farmId: plotRow.farmId,
          plot: watered.value,
        },
      };
    })();
  }

  function harvest(
    userId: string,
    plotId: string,
    playerPos: Vec2
  ): Result<HarvestActionResult> {
    if (!PLOT_ID_REGEX.test(plotId)) {
      return { ok: false, code: 'INVALID_PAYLOAD' };
    }

    const now = nowFn();

    return db.transaction((): Result<HarvestActionResult> => {
      const plotRow = getPlotWithOwner(db, plotId);
      if (!plotRow) {
        return { ok: false, code: 'INVALID_PAYLOAD' };
      }

      if (plotRow.ownerId !== userId) {
        return { ok: false, code: 'NO_PERMISSION' };
      }

      if (!isInInteractRange(playerPos, plotRow.plot.index, INTERACT_RANGE_TOLERANCE)) {
        return { ok: false, code: 'TOO_FAR' };
      }

      const crop = plotRow.plot.cropId ? gameData.getCrop(plotRow.plot.cropId) : undefined;
      const harvested = harvestPlot(plotRow.plot, crop, now);
      if (!harvested.ok) {
        return { ok: false, code: harvested.code };
      }

      const added = adjustInventoryItem(
        db,
        userId,
        harvested.value.yield.itemId,
        harvested.value.yield.qty
      );
      if (!added) {
        return { ok: false, code: 'INTERNAL' };
      }

      savePlot(db, harvested.value.plot);

      return {
        ok: true,
        value: {
          farmId: plotRow.farmId,
          plot: harvested.value.plot,
          economy: getEconomyState(db, userId),
        },
      };
    })();
  }

  return {
    plant,
    water,
    harvest,
  };
}