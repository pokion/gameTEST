import type { CropDef } from '@shared/data-types';
import { derivePlotStatus } from '@shared/plot-logic';
import type { PlotState, PlotStatus } from '@shared/protocol';
import type { Result } from './result.js';

export interface HarvestResult {
  plot: PlotState;
  yield: {
    itemId: string;
    qty: number;
  };
}

function clonePlot(plot: PlotState): PlotState {
  return {
    id: plot.id,
    index: plot.index,
    cropId: plot.cropId,
    stage: plot.stage,
    stageReadyAt: plot.stageReadyAt,
  };
}

export function getPlotView(
  plot: PlotState,
  crop: CropDef | undefined,
  now: number
): { stage: number; status: PlotStatus } {
  return derivePlotStatus(plot, crop, now);
}

export function normalizePlot(
  plot: PlotState,
  crop: CropDef | undefined,
  now: number
): PlotState {
  const derived = derivePlotStatus(plot, crop, now);

  if (
    plot.cropId !== null &&
    crop !== undefined &&
    plot.stageReadyAt !== null &&
    derived.status === 'needs_water' &&
    derived.stage !== plot.stage
  ) {
    return {
      ...clonePlot(plot),
      stage: derived.stage,
      stageReadyAt: null,
    };
  }

  return clonePlot(plot);
}

export function plantPlot(
  plot: PlotState,
  crop: CropDef,
  _now: number
): Result<PlotState> {
  if (plot.cropId !== null) {
    return { ok: false, code: 'PLOT_OCCUPIED' };
  }

  return {
    ok: true,
    value: {
      ...clonePlot(plot),
      cropId: crop.id,
      stage: 0,
      stageReadyAt: null,
    },
  };
}

export function waterPlot(
  plot: PlotState,
  crop: CropDef | undefined,
  now: number,
  timeScale: number = 1
): Result<PlotState> {
  if (!Number.isFinite(timeScale) || timeScale <= 0) {
    return { ok: false, code: 'INVALID_PAYLOAD' };
  }

  const normalized = normalizePlot(plot, crop, now);
  const view = derivePlotStatus(normalized, crop, now);

  if (!normalized.cropId || !crop || view.status === 'empty') {
    return { ok: false, code: 'PLOT_EMPTY' };
  }

  if (view.status !== 'needs_water') {
    return { ok: false, code: 'INVALID_STATE' };
  }

  const baseDurationMs = crop.stageDurationsMs[normalized.stage];
  if (baseDurationMs === undefined) {
    return { ok: false, code: 'INVALID_STATE' };
  }

  const scaledDurationMs = Math.round(baseDurationMs / timeScale);

  return {
    ok: true,
    value: {
      ...normalized,
      stageReadyAt: now + scaledDurationMs,
    },
  };
}

export function harvestPlot(
  plot: PlotState,
  crop: CropDef | undefined,
  now: number
): Result<HarvestResult> {
  const normalized = normalizePlot(plot, crop, now);
  const view = derivePlotStatus(normalized, crop, now);

  if (!normalized.cropId || !crop || view.status === 'empty') {
    return { ok: false, code: 'PLOT_EMPTY' };
  }

  if (view.status !== 'ready') {
    return { ok: false, code: 'TIMER_NOT_READY' };
  }

  return {
    ok: true,
    value: {
      plot: {
        ...clonePlot(plot),
        cropId: null,
        stage: 0,
        stageReadyAt: null,
      },
      yield: {
        itemId: crop.yieldItemId,
        qty: crop.yieldQty,
      },
    },
  };
}