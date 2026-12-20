import './ui.css';
import type { CropDef } from '@shared/data-types';
import { derivePlotStatus } from '@shared/plot-logic';
import type { PlotState } from '@shared/protocol';
import cropsData from '@shared/data/crops.json';

const CROPS_BY_ID = new Map<string, CropDef>(
  (cropsData as CropDef[]).map((crop) => [crop.id, crop])
);

export interface PlotTooltipController {
  show(plot: PlotState, serverNow: number, clientX: number, clientY: number): void;
  move(clientX: number, clientY: number): void;
  hide(): void;
  destroy(): void;
}

function formatRemaining(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes > 0) {
    return `${minutes}m ${seconds.toString().padStart(2, '0')}s`;
  }
  return `${seconds}s`;
}

export function createPlotTooltip(uiRoot: HTMLElement): PlotTooltipController {
  const el = document.createElement('div');
  el.className = 'fwm-plot-tooltip';
  el.style.display = 'none';
  uiRoot.appendChild(el);

  const position = (clientX: number, clientY: number): void => {
    const pad = 12;
    const left = Math.min(
      Math.max(pad, clientX + 14),
      window.innerWidth - 220 - pad
    );
    const top = Math.min(
      Math.max(pad, clientY + 14),
      window.innerHeight - 80 - pad
    );
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  };

  const show = (
    plot: PlotState,
    serverNow: number,
    clientX: number,
    clientY: number
  ): void => {
    const crop = plot.cropId ? CROPS_BY_ID.get(plot.cropId) : undefined;
    const derived = derivePlotStatus(plot, crop, serverNow);

    if (derived.status === 'empty') {
      el.textContent = `Pole #${plot.index + 1} — puste`;
    } else if (derived.status === 'needs_water') {
      el.textContent = `${crop?.name ?? plot.cropId} • Etap ${derived.stage + 1}/${crop?.stages ?? 1} • Wymaga podlania`;
    } else if (derived.status === 'growing') {
      const remaining =
        plot.stageReadyAt !== null ? plot.stageReadyAt - serverNow : 0;
      el.textContent = `${crop?.name ?? plot.cropId} • Etap ${derived.stage + 1}/${crop?.stages ?? 1} • ${formatRemaining(remaining)}`;
    } else {
      el.textContent = `${crop?.name ?? plot.cropId} • Gotowe do zbioru`;
    }

    position(clientX, clientY);
    el.style.display = 'block';
  };

  const move = (clientX: number, clientY: number): void => {
    if (el.style.display === 'none') return;
    position(clientX, clientY);
  };

  const hide = (): void => {
    el.style.display = 'none';
  };

  const destroy = (): void => {
    el.remove();
  };

  return { show, move, hide, destroy };
}