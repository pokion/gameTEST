import './ui.css';
import type { CropDef, ItemDef } from '@shared/data-types';
import { derivePlotStatus } from '@shared/plot-logic';
import type { EconomyState, PlotState } from '@shared/protocol';
import cropsData from '@shared/data/crops.json';
import itemsData from '@shared/data/items.json';

const CROPS = cropsData as CropDef[];
const CROPS_BY_ID = new Map<string, CropDef>(CROPS.map((c) => [c.id, c]));
const ITEMS_BY_ID = new Map<string, ItemDef>(
  (itemsData as ItemDef[]).map((i) => [i.id, i])
);

export interface PlotMenuCallbacks {
  onPlant(plotId: string, cropId: string): void;
  onWater(plotId: string): void;
  onHarvest(plotId: string): void;
}

export interface PlotMenuOpenParams {
  plot: PlotState;
  economy: EconomyState;
  serverNow: number;
  clientX: number;
  clientY: number;
}

export interface PlotMenuController {
  open(params: PlotMenuOpenParams): void;
  refresh(plot: PlotState, economy: EconomyState, serverNow: number): void;
  close(): void;
  isOpen(): boolean;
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

export function createPlotMenu(
  uiRoot: HTMLElement,
  callbacks: PlotMenuCallbacks
): PlotMenuController {
  const menu = document.createElement('div');
  menu.className = 'fwm-plot-menu';
  menu.style.display = 'none';
  uiRoot.appendChild(menu);

  let currentPlotId: string | null = null;

  const positionMenu = (clientX: number, clientY: number): void => {
    const pad = 12;
    const width = 250;
    const height = 220;
    const left = Math.min(
      Math.max(pad, clientX + 12),
      window.innerWidth - width - pad
    );
    const top = Math.min(
      Math.max(pad, clientY + 12),
      window.innerHeight - height - pad
    );
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  };

  const render = (
    plot: PlotState,
    economy: EconomyState,
    serverNow: number
  ): void => {
    const crop = plot.cropId ? CROPS_BY_ID.get(plot.cropId) : undefined;
    const derived = derivePlotStatus(plot, crop, serverNow);

    menu.replaceChildren();

    const header = document.createElement('div');
    header.className = 'fwm-plot-menu__header';
    header.textContent = `Pole #${plot.index + 1}`;
    menu.appendChild(header);

    const statusLine = document.createElement('div');
    statusLine.className = 'fwm-plot-menu__status';

    const actions = document.createElement('div');
    actions.className = 'fwm-plot-menu__actions';

    if (derived.status === 'empty') {
      statusLine.textContent = 'Puste pole — wybierz nasiona';
      menu.appendChild(statusLine);

      const availableSeeds = CROPS.filter(
        (c) => (economy.inventory[c.seedItemId] ?? 0) > 0
      );

      if (availableSeeds.length === 0) {
        const noSeeds = document.createElement('div');
        noSeeds.className = 'fwm-hud__empty';
        noSeeds.textContent = 'Brak nasion w ekwipunku';
        actions.appendChild(noSeeds);
      } else {
        for (const seedCrop of availableSeeds) {
          const qty = economy.inventory[seedCrop.seedItemId] ?? 0;
          const seedItem = ITEMS_BY_ID.get(seedCrop.seedItemId);
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'fwm-btn';
          btn.textContent = `Posadź: ${seedItem?.name ?? seedCrop.name} (x${qty})`;
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            callbacks.onPlant(plot.id, seedCrop.id);
            close();
          });
          actions.appendChild(btn);
        }
      }
    } else if (derived.status === 'needs_water') {
      statusLine.textContent = `${crop?.name ?? plot.cropId} — etap ${derived.stage + 1}/${crop?.stages ?? 1} (wymaga podlania)`;
      menu.appendChild(statusLine);

      const waterBtn = document.createElement('button');
      waterBtn.type = 'button';
      waterBtn.className = 'fwm-btn fwm-btn--primary';
      waterBtn.textContent = 'Podlej';
      waterBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        callbacks.onWater(plot.id);
        close();
      });
      actions.appendChild(waterBtn);
    } else if (derived.status === 'growing') {
      const remaining =
        plot.stageReadyAt !== null ? plot.stageReadyAt - serverNow : 0;
      statusLine.textContent = `${crop?.name ?? plot.cropId} — rośnie (${formatRemaining(remaining)})`;
      menu.appendChild(statusLine);
    } else {
      statusLine.textContent = `${crop?.name ?? plot.cropId} — gotowe do zbioru`;
      menu.appendChild(statusLine);

      const harvestBtn = document.createElement('button');
      harvestBtn.type = 'button';
      harvestBtn.className = 'fwm-btn fwm-btn--harvest';
      harvestBtn.textContent = 'Zbierz';
      harvestBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        callbacks.onHarvest(plot.id);
        close();
      });
      actions.appendChild(harvestBtn);
    }

    menu.appendChild(actions);
  };

  const open = (params: PlotMenuOpenParams): void => {
    currentPlotId = params.plot.id;
    positionMenu(params.clientX, params.clientY);
    render(params.plot, params.economy, params.serverNow);
    menu.style.display = 'block';
  };

  const refresh = (
    plot: PlotState,
    economy: EconomyState,
    serverNow: number
  ): void => {
    if (!currentPlotId || currentPlotId !== plot.id) return;
    render(plot, economy, serverNow);
  };

  const close = (): void => {
    currentPlotId = null;
    menu.style.display = 'none';
  };

  const isOpen = (): boolean => currentPlotId !== null;

  // Zamykamy menu dopiero na wciśnięcie (pointerdown) poza nim, w fazie przechwytywania.
  // Wcześniej używaliśmy zdarzenia click: menu otwierało się przy wciśnięciu myszy
  // na polu, a zdarzenie click z tego samego kliknięcia zamykało je od razu.
  const onOutsidePointerDown = (ev: Event): void => {
    if (!isOpen()) return;
    const target = ev.target as Node | null;
    if (target && menu.contains(target)) return;
    close();
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape' && isOpen()) close();
  };

  document.addEventListener('pointerdown', onOutsidePointerDown, true);
  document.addEventListener('keydown', onKeyDown);

  const destroy = (): void => {
    document.removeEventListener('pointerdown', onOutsidePointerDown, true);
    document.removeEventListener('keydown', onKeyDown);
    menu.remove();
  };

  return { open, refresh, close, isOpen, destroy };
}