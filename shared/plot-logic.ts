import type { CropDef } from './data-types';
import type { PlotState, PlotStatus } from './protocol';

// Wylicza efektywny etap i status pola w danej chwili. Nie zmienia danych.
export function derivePlotStatus(
  plot: PlotState,
  crop: CropDef | undefined,
  now: number
): { stage: number; status: PlotStatus } {
  if (!plot.cropId || !crop) return { stage: 0, status: 'empty' };
  if (plot.stageReadyAt === null) return { stage: plot.stage, status: 'needs_water' };
  if (now < plot.stageReadyAt) return { stage: plot.stage, status: 'growing' };
  // Timer etapu minął.
  if (plot.stage >= crop.stages - 1) return { stage: plot.stage, status: 'ready' };
  return { stage: plot.stage + 1, status: 'needs_water' };
}