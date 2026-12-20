import {
  STARTING_COINS,
  STARTING_INVENTORY,
  STARTING_PLOT_COUNT,
} from '@shared/constants';
import type { CropDef, ItemDef } from '@shared/data-types';
import { derivePlotStatus } from '@shared/plot-logic';
import type {
  ActionError,
  EconomyState,
  FarmState,
  Inventory,
  PlayerState,
  PlotState,
  RoomId,
  RoomState,
  ServerToClientEvents,
  Vec2,
} from '@shared/protocol';
import cropsData from '@shared/data/crops.json';
import itemsData from '@shared/data/items.json';
import type {
  GameConnection,
  MeResponse,
  ServerEventHandler,
  ServerEventName,
} from './GameConnection';

export interface MockConnectionOptions {
  now?: () => number;
  timeScale?: number;
}

const CROPS_BY_ID = new Map<string, CropDef>(
  (cropsData as CropDef[]).map((crop) => [crop.id, crop])
);

const ITEMS_BY_ID = new Map<string, ItemDef>(
  (itemsData as ItemDef[]).map((item) => [item.id, item])
);

function cloneInventory(inv: Inventory): Inventory {
  return { ...inv };
}

function clonePlot(plot: PlotState): PlotState {
  return { ...plot };
}

function clonePlots(plots: PlotState[]): PlotState[] {
  return plots.map(clonePlot);
}

function fail(code: ActionError['code'], message?: string): never {
  const err: ActionError = message ? { code, message } : { code };
  throw err;
}

export class MockConnection implements GameConnection {
  private readonly nowFn: () => number;
  private readonly timeScale: number;

  private readonly userId = 'mock-user-1';
  private readonly userName = 'Gracz';
  private readonly farmId = 'farm:mock-user-1';
  private currentRoomId: RoomId = this.farmId;

  private coins: number = STARTING_COINS;
  private inventory: Inventory = cloneInventory(STARTING_INVENTORY);
  private plots: PlotState[];
  private playerPos: Vec2 = { x: 480, y: 270 };

  private readonly listeners: {
    [K in ServerEventName]: Set<ServerEventHandler<K>>;
  } = {
    'farm:update': new Set(),
    'room:playerJoined': new Set(),
    'room:playerLeft': new Set(),
    'room:snapshot': new Set(),
    'economy:update': new Set(),
  };

  constructor(options: MockConnectionOptions = {}) {
    this.nowFn = options.now ?? (() => Date.now());
    this.timeScale =
      options.timeScale !== undefined && options.timeScale > 0
        ? options.timeScale
        : 60;

    this.plots = Array.from({ length: STARTING_PLOT_COUNT }, (_, index) => ({
      id: `${this.farmId}:${index}`,
      index,
      cropId: null,
      stage: 0,
      stageReadyAt: null,
    }));
  }

  private getEconomy(): EconomyState {
    return {
      coins: this.coins,
      inventory: cloneInventory(this.inventory),
    };
  }

  private getFarmState(): FarmState {
    return {
      farmId: this.farmId,
      ownerId: this.userId,
      type: 'summer',
      expansionLevel: 0,
      plots: clonePlots(this.plots),
    };
  }

  private emit<E extends ServerEventName>(
    event: E,
    payload: Parameters<ServerToClientEvents[E]>[0]
  ): void {
    const set = this.listeners[event];
    for (const handler of set) {
      (handler as (p: typeof payload) => void)(payload);
    }
  }

  private emitFarmUpdate(): void {
    this.emit('farm:update', { plots: clonePlots(this.plots) });
  }

  private normalizePlots(now: number): boolean {
    let changed = false;

    for (let i = 0; i < this.plots.length; i++) {
      const plot = this.plots[i];
      if (!plot.cropId || plot.stageReadyAt === null) continue;

      const crop = CROPS_BY_ID.get(plot.cropId);
      if (!crop) continue;

      if (now >= plot.stageReadyAt) {
        if (plot.stage < crop.stages - 1) {
          plot.stage += 1;
          plot.stageReadyAt = null;
          changed = true;
        }
      }
    }

    return changed;
  }

  private findPlot(plotId: string): PlotState {
    const plot = this.plots.find((p) => p.id === plotId);
    if (!plot) {
      fail('INVALID_PAYLOAD', `Nieznane pole: ${plotId}`);
    }
    return plot;
  }

  async getMe(): Promise<MeResponse> {
    return {
      userId: this.userId,
      name: this.userName,
      homeFarmId: this.farmId,
      economy: this.getEconomy(),
    };
  }

  async joinRoom(roomId: RoomId): Promise<RoomState> {
    if (roomId !== 'town' && roomId !== this.farmId) {
      if (roomId.startsWith('farm:')) {
        fail('NO_PERMISSION', 'Brak dostępu do cudzej farmy');
      }
      fail('UNKNOWN_ROOM', `Nieznany pokój: ${roomId}`);
    }

    const now = this.nowFn();
    this.normalizePlots(now);
    this.currentRoomId = roomId;

    const you: PlayerState = {
      id: this.userId,
      name: this.userName,
      pos: { ...this.playerPos },
    };

    const roomState: RoomState = {
      roomId,
      serverTime: now,
      you,
      players: [],
    };

    if (roomId === this.farmId) {
      roomState.farm = this.getFarmState();
    }

    return roomState;
  }

  async movePlayer(dir: Vec2): Promise<void> {
    this.playerPos = {
      x: this.playerPos.x + dir.x,
      y: this.playerPos.y + dir.y,
    };
  }

  async plant(
    plotId: string,
    cropId: string
  ): Promise<{ plot: PlotState; economy: EconomyState }> {
    const now = this.nowFn();
    this.normalizePlots(now);

    const crop = CROPS_BY_ID.get(cropId);
    if (!crop) {
      fail('UNKNOWN_ITEM', `Nieznana roślina: ${cropId}`);
    }

    const plot = this.findPlot(plotId);
    if (plot.cropId !== null) {
      fail('PLOT_OCCUPIED', 'Pole jest już zajęte');
    }

    const seedQty = this.inventory[crop.seedItemId] ?? 0;
    if (seedQty < 1) {
      fail('NOT_ENOUGH_ITEMS', 'Brak nasion');
    }

    this.inventory[crop.seedItemId] = seedQty - 1;
    if (this.inventory[crop.seedItemId] === 0) {
      delete this.inventory[crop.seedItemId];
    }

    plot.cropId = crop.id;
    plot.stage = 0;
    plot.stageReadyAt = null;

    this.emitFarmUpdate();

    return {
      plot: clonePlot(plot),
      economy: this.getEconomy(),
    };
  }

  async water(plotId: string): Promise<{ plot: PlotState }> {
    const now = this.nowFn();
    this.normalizePlots(now);

    const plot = this.findPlot(plotId);
    if (plot.cropId === null) {
      fail('PLOT_EMPTY', 'Pole jest puste');
    }

    const crop = CROPS_BY_ID.get(plot.cropId);
    if (!crop) {
      fail('INVALID_STATE', 'Brak definicji rośliny');
    }

    const derived = derivePlotStatus(plot, crop, now);
    if (derived.status !== 'needs_water' || plot.stageReadyAt !== null) {
      fail('INVALID_STATE', 'Pole nie wymaga podlania');
    }

    const stageDuration = crop.stageDurationsMs[plot.stage];
    if (stageDuration === undefined) {
      fail('INVALID_STATE', 'Brak czasu trwania etapu');
    }

    plot.stageReadyAt = now + stageDuration / this.timeScale;

    this.emitFarmUpdate();

    return {
      plot: clonePlot(plot),
    };
  }

  async harvest(
    plotId: string
  ): Promise<{ plot: PlotState; economy: EconomyState }> {
    const now = this.nowFn();
    this.normalizePlots(now);

    const plot = this.findPlot(plotId);
    if (plot.cropId === null) {
      fail('PLOT_EMPTY', 'Pole jest puste');
    }

    const crop = CROPS_BY_ID.get(plot.cropId);
    if (!crop) {
      fail('INVALID_STATE', 'Brak definicji rośliny');
    }

    const derived = derivePlotStatus(plot, crop, now);
    if (derived.status !== 'ready') {
      fail('TIMER_NOT_READY', 'Plon nie jest jeszcze gotowy do zbioru');
    }

    this.inventory[crop.yieldItemId] =
      (this.inventory[crop.yieldItemId] ?? 0) + crop.yieldQty;

    plot.cropId = null;
    plot.stage = 0;
    plot.stageReadyAt = null;

    this.emitFarmUpdate();

    return {
      plot: clonePlot(plot),
      economy: this.getEconomy(),
    };
  }

  async buy(itemId: string, qty: number): Promise<{ economy: EconomyState }> {
    if (!Number.isInteger(qty) || qty <= 0) {
      fail('INVALID_PAYLOAD', 'Nieprawidłowa ilość');
    }

    const item = ITEMS_BY_ID.get(itemId);
    if (!item || item.buyPrice === null) {
      fail('UNKNOWN_ITEM', 'Przedmiot niedostępny w sklepie');
    }

    const totalCost = item.buyPrice * qty;
    if (this.coins < totalCost) {
      fail('NOT_ENOUGH_MONEY', 'Za mało monet');
    }

    this.coins -= totalCost;
    this.inventory[itemId] = (this.inventory[itemId] ?? 0) + qty;

    return { economy: this.getEconomy() };
  }

  async sell(itemId: string, qty: number): Promise<{ economy: EconomyState }> {
    if (!Number.isInteger(qty) || qty <= 0) {
      fail('INVALID_PAYLOAD', 'Nieprawidłowa ilość');
    }

    const item = ITEMS_BY_ID.get(itemId);
    if (!item || item.sellPrice === null) {
      fail('UNKNOWN_ITEM', 'Przedmiot nie podlega skupowi');
    }

    const currentQty = this.inventory[itemId] ?? 0;
    if (currentQty < qty) {
      fail('NOT_ENOUGH_ITEMS', 'Za mało przedmiotów w ekwipunku');
    }

    this.inventory[itemId] = currentQty - qty;
    if (this.inventory[itemId] === 0) {
      delete this.inventory[itemId];
    }
    this.coins += item.sellPrice * qty;

    return { economy: this.getEconomy() };
  }

  on<E extends ServerEventName>(
    event: E,
    handler: ServerEventHandler<E>
  ): () => void {
    const set = this.listeners[event] as Set<ServerEventHandler<E>>;
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  getCurrentRoomId(): RoomId {
    return this.currentRoomId;
  }
}