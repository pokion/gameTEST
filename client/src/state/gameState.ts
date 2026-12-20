import type { EconomyState, Inventory, PlayerState, PlotState } from '@shared/protocol';

export type GameStateListener = (snapshot: GameStateSnapshot) => void;

export interface GameStateSnapshot {
  economy: EconomyState;
  plots: PlotState[];
  players: PlayerState[];
  serverTimeOffset: number;
}

export class GameStateStore {
  private coins = 0;
  private inventory: Inventory = {};
  private plots: PlotState[] = [];
  private players: PlayerState[] = [];
  private serverTimeOffset = 0;
  private readonly listeners = new Set<GameStateListener>();

  getSnapshot(): GameStateSnapshot {
    return {
      economy: {
        coins: this.coins,
        inventory: { ...this.inventory },
      },
      plots: this.plots.map((plot) => ({ ...plot })),
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        pos: { x: p.pos.x, y: p.pos.y },
      })),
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

  applyEconomyUpdate(economy: EconomyState): void {
    this.setEconomy(economy);
  }

  setPlots(plots: PlotState[]): void {
    this.plots = plots.map((plot) => ({ ...plot }));
    this.notify();
  }

  setPlayers(players: PlayerState[]): void {
    this.players = players.map((p) => ({
      id: p.id,
      name: p.name,
      pos: { x: p.pos.x, y: p.pos.y },
    }));
    this.notify();
  }

  upsertPlayer(player: PlayerState): void {
    const idx = this.players.findIndex((p) => p.id === player.id);
    const copy: PlayerState = {
      id: player.id,
      name: player.name,
      pos: { x: player.pos.x, y: player.pos.y },
    };
    if (idx === -1) {
      this.players.push(copy);
    } else {
      this.players[idx] = copy;
    }
    this.notify();
  }

  removePlayer(playerId: string): void {
    this.players = this.players.filter((p) => p.id !== playerId);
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