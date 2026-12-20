import type { PlotStatus } from '@shared/protocol';

export type ToolSelection =
  | null
  | { kind: 'water' }
  | { kind: 'harvest' }
  | { kind: 'seed'; cropId: string };

export type ResolvedPlotAction =
  | { action: 'plant'; cropId: string }
  | { action: 'water' }
  | { action: 'harvest' }
  | { action: null; hint: string };

export function resolvePlotAction(
  tool: ToolSelection,
  plotStatus: PlotStatus
): ResolvedPlotAction {
  if (!tool) {
    return {
      action: null,
      hint: 'Najpierw wybierz narzędzie z paska.',
    };
  }

  if (tool.kind === 'seed') {
    if (plotStatus !== 'empty') {
      return {
        action: null,
        hint: 'Pole jest już zajęte.',
      };
    }
    return { action: 'plant', cropId: tool.cropId };
  }

  if (tool.kind === 'water') {
    if (plotStatus === 'empty') {
      return {
        action: null,
        hint: 'Nie ma tu nic do podlania.',
      };
    }
    if (plotStatus !== 'needs_water') {
      return {
        action: null,
        hint: 'Ta roślina nie wymaga teraz podlania.',
      };
    }
    return { action: 'water' };
  }

  if (plotStatus === 'empty') {
    return {
      action: null,
      hint: 'Nic jeszcze nie urosło.',
    };
  }
  if (plotStatus !== 'ready') {
    return {
      action: null,
      hint: 'Nic jeszcze nie urosło.',
    };
  }
  return { action: 'harvest' };
}