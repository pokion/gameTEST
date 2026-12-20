// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlotMenu, type PlotMenuController } from '../src/ui/plotMenu';
import type { EconomyState, PlotState } from '@shared/protocol';

// Symuluje pełne kliknięcie myszą tak, jak robi to przeglądarka:
// pointerdown -> mousedown -> (Phaser otwiera menu) -> pointerup -> mouseup -> click.
function fireEvent(target: EventTarget, type: string): void {
  target.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
}

const economy: EconomyState = { coins: 100, inventory: { seed_carrot: 5 } };
const emptyPlot: PlotState = {
  id: 'farm:0',
  index: 0,
  cropId: null,
  stage: 0,
  stageReadyAt: null,
};

describe('menu pola', () => {
  let uiRoot: HTMLElement;
  let canvas: HTMLCanvasElement;
  let menu: PlotMenuController;
  const onPlant = vi.fn();

  const openLikePhaser = (): void => {
    fireEvent(canvas, 'pointerdown');
    fireEvent(canvas, 'mousedown');
    menu.open({ plot: emptyPlot, economy, serverNow: 1000, clientX: 100, clientY: 100 });
    fireEvent(canvas, 'pointerup');
    fireEvent(canvas, 'mouseup');
    fireEvent(canvas, 'click');
  };

  beforeEach(() => {
    document.body.innerHTML = '';
    canvas = document.createElement('canvas');
    uiRoot = document.createElement('div');
    document.body.append(canvas, uiRoot);
    onPlant.mockClear();
    menu = createPlotMenu(uiRoot, { onPlant, onWater: vi.fn(), onHarvest: vi.fn() });
  });

  afterEach(() => menu.destroy());

  it('zostaje otwarte po zakończeniu kliknięcia w pole', () => {
    openLikePhaser();
    expect(menu.isOpen()).toBe(true);
  });

  it('pozwala kliknąć przycisk sadzenia i wtedy się zamyka', () => {
    openLikePhaser();
    expect(menu.isOpen()).toBe(true);
    const button = uiRoot.querySelector('button') as HTMLButtonElement;
    expect(button).not.toBeNull();
    fireEvent(button, 'pointerdown');
    fireEvent(button, 'mousedown');
    fireEvent(button, 'pointerup');
    fireEvent(button, 'mouseup');
    fireEvent(button, 'click');
    expect(onPlant).toHaveBeenCalledWith('farm:0', 'carrot');
    expect(menu.isOpen()).toBe(false);
  });

  it('zamyka się po kliknięciu poza menu', () => {
    openLikePhaser();
    fireEvent(canvas, 'pointerdown');
    fireEvent(canvas, 'mousedown');
    fireEvent(canvas, 'pointerup');
    fireEvent(canvas, 'mouseup');
    fireEvent(canvas, 'click');
    expect(menu.isOpen()).toBe(false);
  });

  it('zamyka się klawiszem Escape', () => {
    openLikePhaser();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(menu.isOpen()).toBe(false);
  });
});