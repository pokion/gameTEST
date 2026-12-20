import type { EconomyState, Inventory, PlotState } from '@shared/protocol';

export type GameStateListener = (snapshot: GameStateSnapshot) => void;

export interface GameStateSnapshot {
  economy: EconomyState;
  plots: PlotState[];
  serverTimeOffset: number;
}

export class GameStateStore {
  private coins = 0;
  private inventory: Inventory = {};
  private plots: PlotState[] = [];
  private serverTimeOffset = 0;
  private readonly listeners = new Set<GameStateListener>();

  getSnapshot(): GameStateSnapshot {
    return {
      economy: {
        coins: this.coins,
        inventory: { ...this.inventory },
      },
      plots: this.plots.map((plot) => ({ ...plot })),
      serverTimeOffset: this.serverTimeOffset,
    };
  }

  get economy(): EconomyState {
    return {
      coins: this.coins,
      inventory: { ...this.inventory },
    };
  }

  get plotList(): PlotState[] {
    return this.plots.map((plot) => ({ ...plot }));
  }

  get timeOffset(): number {
    return this.serverTimeOffset;
  }

  setEconomy(economy: EconomyState): void {
    this.coins = economy.coins;
    this.inventory = { ...economy.inventory };
    this.notify();
  }

  setPlots(plots: PlotState[]): void {
    this.plots = plots.map((plot) => ({ ...plot }));
    this.notify();
  }

  syncServerTime(serverTime: number, localNow: number = Date.now()): void {
    this.serverTimeOffset = serverTime - localNow;
    this.notify();
  }

  subscribe(listener: GameStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

export const gameState = new GameStateStore();