import { FARM_WORLD, INTERACT_RANGE } from './constants';
import type { Vec2 } from './protocol';

export const PLOT_COLUMNS = 3;
export const PLOT_SIZE = 120;
export const PLOT_GAP = 24;
const GRID_ORIGIN_Y = 80;

// Środek pola o danym indeksie w układzie świata (to samo liczy klient i serwer).
export function getPlotCenter(index: number): Vec2 {
  const col = index % PLOT_COLUMNS;
  const row = Math.floor(index / PLOT_COLUMNS);
  const gridWidth = PLOT_COLUMNS * PLOT_SIZE + (PLOT_COLUMNS - 1) * PLOT_GAP;
  const originX = (FARM_WORLD.width - gridWidth) / 2;
  return {
    x: originX + col * (PLOT_SIZE + PLOT_GAP) + PLOT_SIZE / 2,
    y: GRID_ORIGIN_Y + row * (PLOT_SIZE + PLOT_GAP) + PLOT_SIZE / 2,
  };
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function isInInteractRange(pos: Vec2, plotIndex: number, tolerance = 0): boolean {
  return distance(pos, getPlotCenter(plotIndex)) <= INTERACT_RANGE + tolerance;
}
