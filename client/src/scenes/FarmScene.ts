import Phaser from 'phaser';
import {
  FARM_WORLD,
  INTERACT_RANGE,
  MOVE_TICK_HZ,
  WALK_STOP_DISTANCE,
} from '@shared/constants';
import type { CropDef } from '@shared/data-types';
import {
  distance,
  getPlotCenter,
  isInInteractRange,
  PLOT_SIZE,
} from '@shared/farm-layout';
import { derivePlotStatus } from '@shared/plot-logic';
import type {
  ActionError,
  PlotState,
  PlotStatus,
  RoomId,
  Vec2,
} from '@shared/protocol';
import cropsData from '@shared/data/crops.json';
import { USE_MOCK } from '../env';
import { createConnection } from '../net/createConnection';
import type { GameConnection } from '../net/GameConnection';
import { SocketConnection } from '../net/SocketConnection';
import { gameState } from '../state/gameState';
import { createActionBar, type ActionBarController } from '../ui/actionBar';
import { createHud, type HudController } from '../ui/hud';
import { createPlotTooltip, type PlotTooltipController } from '../ui/plotTooltip';
import { createShopPanel, type ShopPanelController } from '../ui/shopPanel';
import { createToastController, type ToastController } from '../ui/toast';
import { resolvePlotAction, type ToolSelection } from '../ui/toolLogic';
import { PlayersLayer } from '../world/players';
import { TOKEN_STORAGE_KEY, USERNAME_STORAGE_KEY } from './LoginScene';

const CROPS_BY_ID = new Map<string, CropDef>(
  (cropsData as CropDef[]).map((crop) => [crop.id, crop])
);

const RENDER_DELAY_MS = 100;
const PENDING_ACTION_TIMEOUT_MS = 10_000;
const MOVE_SEND_INTERVAL_MS = 1000 / MOVE_TICK_HZ;

const STATUS_COLORS: Record<PlotStatus, number> = {
  empty: 0x4e342e,
  needs_water: 0x1565c0,
  growing: 0x2e7d32,
  ready: 0xf9a825,
};

const ERROR_MESSAGES: Record<string, string> = {
  INVALID_PAYLOAD: 'Nieprawidłowe dane żądania.',
  NOT_AUTHENTICATED: 'Brak autoryzacji.',
  NO_PERMISSION: 'Brak uprawnień do tej farmy.',
  NOT_ENOUGH_MONEY: 'Za mało monet.',
  NOT_ENOUGH_ITEMS: 'Brak nasion lub przedmiotów.',
  PLOT_OCCUPIED: 'Pole jest już zajęte.',
  PLOT_EMPTY: 'Pole jest puste.',
  TIMER_NOT_READY: 'Jeszcze nie gotowe.',
  UNKNOWN_ITEM: 'Nieznany przedmiot.',
  UNKNOWN_ROOM: 'Nieznany pokój.',
  RATE_LIMITED: 'Zbyt wiele żądań, spróbuj za chwilę.',
  INVALID_STATE: 'Akcja niedozwolona w obecnym stanie pola.',
  TOO_FAR: 'Podejdź bliżej pola.',
  INTERNAL: 'Błąd serwera.',
};

interface PlotVisual {
  rect: Phaser.GameObjects.Rectangle;
  titleText: Phaser.GameObjects.Text;
  subText: Phaser.GameObjects.Text;
}

interface PendingAction {
  plotId: string;
  plotIndex: number;
  action: 'plant' | 'water' | 'harvest';
  cropId?: string;
  expiresAt: number;
}

export interface FarmSceneInitData {
  token?: string;
}

function formatSeconds(remainingMs: number): string {
  const sec = Math.max(0, Math.ceil(remainingMs / 1000));
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return min > 0 ? `${min}m ${rem.toString().padStart(2, '0')}s` : `${rem}s`;
}

function isTextInputFocused(): boolean {
  const active = document.activeElement;
  if (!active) return false;
  const tag = active.tagName.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    (active as HTMLElement).isContentEditable
  );
}

export class FarmScene extends Phaser.Scene {
  private token = '';
  private localUserId = '';
  private connection: GameConnection | null = null;
  private hud: HudController | null = null;
  private actionBar: ActionBarController | null = null;
  private shopPanel: ShopPanelController | null = null;
  private tooltip: PlotTooltipController | null = null;
  private toast: ToastController | null = null;
  private playersLayer: PlayersLayer | null = null;

  private unsubscribers: Array<() => void> = [];
  private tickTimer: Phaser.Time.TimerEvent | null = null;

  private readonly plotVisuals = new Map<string, PlotVisual>();
  private selectedTool: ToolSelection = null;
  private pendingAction: PendingAction | null = null;
  private moveMarker: Phaser.GameObjects.Arc | null = null;
  private moveMarkerTimer: Phaser.Time.TimerEvent | null = null;

  private readonly pressedKeys = new Set<string>();
  private lastSentDir: Vec2 = { x: 0, y: 0 };
  private lastMoveSendAt = 0;

  private isLoggingOut = false;
  private isSyncing = false;

  constructor() {
    super({ key: 'FarmScene' });
  }

  init(data?: FarmSceneInitData): void {
    this.token =
      data?.token ??
      (typeof localStorage !== 'undefined'
        ? localStorage.getItem(TOKEN_STORAGE_KEY) ?? ''
        : '');
    this.isLoggingOut = false;
  }

  create(): void {
    const uiRoot = document.getElementById('ui') ?? document.body;

    this.toast = createToastController(uiRoot);
    this.tooltip = createPlotTooltip(uiRoot);
    this.hud = createHud(uiRoot, {
      showLogout: !USE_MOCK,
      onLogout: () => this.handleLogout(),
      onToggleShop: () => {
        this.shopPanel?.toggle();
        this.hud?.setShopActive?.(this.shopPanel?.isOpen() ?? false);
      },
    });
    this.shopPanel = createShopPanel(uiRoot, {
      onBuy: (itemId, qty) => this.handleBuy(itemId, qty),
      onSell: (itemId, qty) => this.handleSell(itemId, qty),
      onClose: () => this.hud?.setShopActive?.(false),
    });
    this.actionBar = createActionBar(uiRoot, (tool) => {
      this.selectedTool = tool;
      this.cancelPendingAction();
      this.actionBar?.update(gameState.economy, this.selectedTool);
    });

    this.add
      .text(FARM_WORLD.width / 2, 36, 'Moja farma', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '28px',
        color: '#e8f5e9',
      })
      .setOrigin(0.5)
      .setDepth(2);

    this.setupInputListeners();

    this.unsubscribers.push(
      gameState.subscribe((snapshot) => {
        this.syncSelectedToolWithInventory(snapshot.economy.inventory);
        this.hud?.update(snapshot.economy);
        this.shopPanel?.update(snapshot.economy);
        this.actionBar?.update(snapshot.economy, this.selectedTool);
        this.rebuildPlotGrid(snapshot.plots);
        this.refreshPlotVisuals();
      })
    );

    this.tickTimer = this.time.addEvent({
      delay: 1000,
      loop: true,
      callback: () => this.refreshPlotVisuals(),
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.cleanup());

    void this.bootstrap();
  }

  update(time: number): void {
    const snapshot = gameState.getSnapshot();
    const serverNow = Date.now() + snapshot.serverTimeOffset;
    const renderTime = serverNow - RENDER_DELAY_MS;

    this.playersLayer?.updateRender(renderTime);
    this.flushKeyboardMovement(time);

    if (this.pendingAction) {
      if (time >= this.pendingAction.expiresAt) {
        this.cancelPendingAction();
      } else {
        const localPos = this.playersLayer?.getLocalPosition();
        if (
          localPos &&
          isInInteractRange(localPos, this.pendingAction.plotIndex)
        ) {
          const pending = this.pendingAction;
          this.pendingAction = null;
          void this.executeResolvedAction(
            pending.plotId,
            pending.action,
            pending.cropId
          );
        }
      }
    }
  }

  private setupInputListeners(): void {
    this.input.on(
      'pointerdown',
      (
        pointer: Phaser.Input.Pointer,
        currentlyOver: Phaser.GameObjects.GameObject[]
      ) => {
        if (currentlyOver.length > 0) return;
        this.cancelPendingAction();
        const worldPoint: Vec2 = {
          x: Math.min(Math.max(pointer.worldX, 0), FARM_WORLD.width),
          y: Math.min(Math.max(pointer.worldY, 0), FARM_WORLD.height),
        };
        this.showMoveMarker(worldPoint);
        this.connection?.moveTo(worldPoint);
      }
    );

    const onKeyDown = (ev: KeyboardEvent): void => {
      if (isTextInputFocused()) return;

      if (ev.key === 'Escape') {
        if (this.shopPanel?.isOpen()) {
          this.shopPanel.close();
          this.hud?.setShopActive?.(false);
          return;
        }
        this.selectedTool = null;
        this.cancelPendingAction();
        this.actionBar?.update(gameState.economy, this.selectedTool);
        return;
      }

      if (ev.key >= '1' && ev.key <= '9') {
        const keyNum = Number(ev.key);
        const slot = this.actionBar?.getSlots().find((s) => s.keyNumber === keyNum);
        if (slot) {
          const same =
            this.selectedTool !== null &&
            this.selectedTool.kind === slot.tool.kind &&
            (slot.tool.kind !== 'seed' ||
              (this.selectedTool.kind === 'seed' &&
                this.selectedTool.cropId === slot.tool.cropId));
          this.selectedTool = same ? null : slot.tool;
          this.cancelPendingAction();
          this.actionBar?.update(gameState.economy, this.selectedTool);
        }
        return;
      }

      const code = ev.code;
      if (
        code === 'KeyW' ||
        code === 'KeyA' ||
        code === 'KeyS' ||
        code === 'KeyD' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight'
      ) {
        this.pressedKeys.add(code);
      }
    };

    const onKeyUp = (ev: KeyboardEvent): void => {
      this.pressedKeys.delete(ev.code);
    };

    const onWindowBlur = (): void => {
      this.pressedKeys.clear();
      this.sendDirIfChanged({ x: 0, y: 0 }, performance.now(), true);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);

    this.unsubscribers.push(() => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    });
  }

  private computeKeyboardDir(): Vec2 {
    if (isTextInputFocused()) return { x: 0, y: 0 };

    let x = 0;
    let y = 0;
    if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) x -= 1;
    if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) x += 1;
    if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) y -= 1;
    if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) y += 1;

    if (x === 0 && y === 0) return { x: 0, y: 0 };
    const len = Math.hypot(x, y);
    return { x: x / len, y: y / len };
  }

  private flushKeyboardMovement(nowMs: number): void {
    const dir = this.computeKeyboardDir();
    if (dir.x !== 0 || dir.y !== 0) {
      this.cancelPendingAction();
    }
    this.sendDirIfChanged(dir, nowMs, false);
  }

  private sendDirIfChanged(dir: Vec2, nowMs: number, force: boolean): void {
    const changed =
      dir.x !== this.lastSentDir.x || dir.y !== this.lastSentDir.y;

    if (!changed && !force) return;
    if (!force && nowMs - this.lastMoveSendAt < MOVE_SEND_INTERVAL_MS) return;

    this.lastSentDir = dir;
    this.lastMoveSendAt = nowMs;
    void this.connection?.movePlayer(dir);
  }

  private showMoveMarker(pos: Vec2): void {
    this.moveMarker?.destroy();
    this.moveMarkerTimer?.remove();

    this.moveMarker = this.add
      .circle(pos.x, pos.y, 8, 0xffe082, 0.7)
      .setStrokeStyle(2, 0xffffff)
      .setDepth(5);

    this.moveMarkerTimer = this.time.delayedCall(1000, () => {
      this.moveMarker?.destroy();
      this.moveMarker = null;
      this.moveMarkerTimer = null;
    });
  }

  private cancelPendingAction(): void {
    this.pendingAction = null;
  }

  private syncSelectedToolWithInventory(inventory: Record<string, number>): void {
    if (!this.selectedTool || this.selectedTool.kind !== 'seed') return;
    const crop = CROPS_BY_ID.get(this.selectedTool.cropId);
    if (!crop || (inventory[crop.seedItemId] ?? 0) <= 0) {
      this.selectedTool = null;
      this.cancelPendingAction();
    }
  }

  private async bootstrap(): Promise<void> {
    const conn = createConnection(this.token);
    this.connection = conn;

    this.unsubscribers.push(
      conn.on('farm:update', ({ plots }) => {
        gameState.setPlots(plots);
      }),
      conn.on('economy:update', ({ economy }) => {
        gameState.applyEconomyUpdate(economy);
      }),
      conn.on('room:playerJoined', (player) => {
        gameState.upsertPlayer(player);
        this.playersLayer?.upsert(player, Date.now() + gameState.timeOffset);
      }),
      conn.on('room:playerLeft', ({ id }) => {
        gameState.removePlayer(id);
        this.playersLayer?.remove(id);
      }),
      conn.on('room:snapshot', ({ t, players }) => {
        this.playersLayer?.applySnapshot(t, players);
      })
    );

    if (conn instanceof SocketConnection) {
      this.unsubscribers.push(
        conn.onConnectError((message) => {
          if (this.isLoggingOut) return;
          if (message === 'NOT_AUTHENTICATED') {
            this.clearAuthAndReturnToLogin(
              'Sesja wygasła lub brak autoryzacji. Zaloguj się ponownie.'
            );
          }
        }),
        conn.onDisconnect(() => {
          if (this.isLoggingOut) return;
          this.toast?.show('Utracono połączenie...', 'error', 5000);
        }),
        conn.onReconnect(() => {
          if (this.isLoggingOut) return;
          this.toast?.show('Połączono ponownie.', 'info', 2500);
          void this.syncSessionState();
        })
      );
    }

    await this.syncSessionState();
  }

  private async syncSessionState(): Promise<void> {
    if (!this.connection || this.isSyncing || this.isLoggingOut) return;
    this.isSyncing = true;

    try {
      const me = await this.connection.getMe();
      this.localUserId = me.userId;
      gameState.setEconomy(me.economy);

      const farmRoomId: RoomId = `farm:${me.homeFarmId.replace(/^farm:/, '')}`;
      const roomState = await this.connection.joinRoom(farmRoomId);
      gameState.syncServerTime(roomState.serverTime);

      const allPlayers = [roomState.you, ...roomState.players];
      gameState.setPlayers(allPlayers);

      if (!this.playersLayer) {
        this.playersLayer = new PlayersLayer(this, this.localUserId);
      }
      this.playersLayer.seed(allPlayers, roomState.serverTime);

      if (roomState.farm) {
        gameState.setPlots(roomState.farm.plots);
      }
    } catch (err) {
      if (this.isLoggingOut) return;
      const actionErr = err as ActionError | undefined;
      if (actionErr?.code === 'NOT_AUTHENTICATED') {
        this.clearAuthAndReturnToLogin(
          'Sesja wygasła lub brak autoryzacji. Zaloguj się ponownie.'
        );
        return;
      }
      this.showActionError(err, 'Nie udało się załadować farmy.');
    } finally {
      this.isSyncing = false;
    }
  }

  private clearAuthAndReturnToLogin(errorMessage: string): void {
    if (this.isLoggingOut) return;
    this.isLoggingOut = true;

    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USERNAME_STORAGE_KEY);
    }

    this.connection?.disconnect?.();
    this.scene.start('LoginScene', { errorMessage });
  }

  private handleLogout(): void {
    if (this.isLoggingOut) return;
    this.isLoggingOut = true;

    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USERNAME_STORAGE_KEY);
    }

    this.connection?.disconnect?.();
    this.scene.start('LoginScene');
  }

  private rebuildPlotGrid(plots: PlotState[]): void {
    const existingIds = Array.from(this.plotVisuals.keys());
    const nextIds = new Set(plots.map((p) => p.id));

    const sameLayout =
      existingIds.length === plots.length &&
      existingIds.every((id) => nextIds.has(id));

    if (sameLayout) return;

    for (const visual of this.plotVisuals.values()) {
      visual.rect.destroy();
      visual.titleText.destroy();
      visual.subText.destroy();
    }
    this.plotVisuals.clear();

    for (const plot of plots) {
      const center = getPlotCenter(plot.index);

      const rect = this.add
        .rectangle(center.x, center.y, PLOT_SIZE, PLOT_SIZE, STATUS_COLORS.empty, 0.95)
        .setStrokeStyle(3, 0xa5d6a7)
        .setDepth(1)
        .setInteractive({ useHandCursor: true });

      const titleText = this.add
        .text(center.x, center.y - 14, '', {
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '16px',
          fontStyle: 'bold',
          color: '#ffffff',
          align: 'center',
        })
        .setOrigin(0.5)
        .setDepth(2);

      const subText = this.add
        .text(center.x, center.y + 16, '', {
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '12px',
          color: '#f1f8e9',
          align: 'center',
        })
        .setOrigin(0.5)
        .setDepth(2);

      rect.on('pointerover', (pointer: Phaser.Input.Pointer) => {
        const snapshot = gameState.getSnapshot();
        const currentPlot = snapshot.plots.find((p) => p.id === plot.id);
        if (!currentPlot) return;
        const serverNow = Date.now() + snapshot.serverTimeOffset;
        const ev = pointer.event as MouseEvent | undefined;
        this.tooltip?.show(
          currentPlot,
          serverNow,
          ev?.clientX ?? window.innerWidth / 2,
          ev?.clientY ?? window.innerHeight / 2
        );
      });

      rect.on('pointermove', (pointer: Phaser.Input.Pointer) => {
        const ev = pointer.event as MouseEvent | undefined;
        if (ev) {
          this.tooltip?.move(ev.clientX, ev.clientY);
        }
      });

      rect.on('pointerout', () => {
        this.tooltip?.hide();
      });

      rect.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        pointer.event?.stopPropagation();
        this.onPlotClicked(plot.id);
      });

      this.plotVisuals.set(plot.id, { rect, titleText, subText });
    }
  }

  private onPlotClicked(plotId: string): void {
    const snapshot = gameState.getSnapshot();
    const plot = snapshot.plots.find((p) => p.id === plotId);
    if (!plot) return;

    const serverNow = Date.now() + snapshot.serverTimeOffset;
    const crop = plot.cropId ? CROPS_BY_ID.get(plot.cropId) : undefined;
    const derived = derivePlotStatus(plot, crop, serverNow);

    const resolved = resolvePlotAction(this.selectedTool, derived.status);
    if (!resolved.action) {
      this.toast?.show(resolved.hint, 'error');
      return;
    }

    const center = getPlotCenter(plot.index);
    const localPos = this.playersLayer?.getLocalPosition();
    const inRange =
      localPos !== null &&
      localPos !== undefined &&
      distance(localPos, center) <= INTERACT_RANGE;

    if (inRange) {
      this.cancelPendingAction();
      void this.executeResolvedAction(plot.id, resolved.action, resolved.cropId);
      return;
    }

    this.pendingAction = {
      plotId: plot.id,
      plotIndex: plot.index,
      action: resolved.action,
      cropId: resolved.cropId,
      expiresAt: this.time.now + PENDING_ACTION_TIMEOUT_MS,
    };

    this.showMoveMarker(center);
    this.connection?.moveTo(center, WALK_STOP_DISTANCE);
  }

  private async executeResolvedAction(
    plotId: string,
    action: 'plant' | 'water' | 'harvest',
    cropId?: string
  ): Promise<void> {
    if (!this.connection) return;
    try {
      if (action === 'plant' && cropId) {
        const res = await this.connection.plant(plotId, cropId);
        gameState.setEconomy(res.economy);
        this.replacePlot(res.plot);
      } else if (action === 'water') {
        const res = await this.connection.water(plotId);
        this.replacePlot(res.plot);
      } else if (action === 'harvest') {
        const res = await this.connection.harvest(plotId);
        gameState.setEconomy(res.economy);
        this.replacePlot(res.plot);
      }
    } catch (err) {
      this.showActionError(err, 'Nie udało się wykonać akcji.');
    }
  }

  private async handleBuy(itemId: string, qty: number): Promise<void> {
    if (!this.connection) return;
    try {
      const res = await this.connection.buy(itemId, qty);
      gameState.applyEconomyUpdate(res.economy);
    } catch (err) {
      this.showActionError(err, 'Nie udało się kupić przedmiotu.');
    }
  }

  private async handleSell(itemId: string, qty: number): Promise<void> {
    if (!this.connection) return;
    try {
      const res = await this.connection.sell(itemId, qty);
      gameState.applyEconomyUpdate(res.economy);
    } catch (err) {
      this.showActionError(err, 'Nie udało się sprzedać przedmiotu.');
    }
  }

  private replacePlot(updated: PlotState): void {
    const plots = gameState.plotList.map((p) =>
      p.id === updated.id ? updated : p
    );
    gameState.setPlots(plots);
  }

  private refreshPlotVisuals(): void {
    const snapshot = gameState.getSnapshot();
    const serverNow = Date.now() + snapshot.serverTimeOffset;

    for (const plot of snapshot.plots) {
      const visual = this.plotVisuals.get(plot.id);
      if (!visual) continue;

      const crop = plot.cropId ? CROPS_BY_ID.get(plot.cropId) : undefined;
      const derived = derivePlotStatus(plot, crop, serverNow);

      visual.rect.setFillStyle(STATUS_COLORS[derived.status], 0.95);

      if (derived.status === 'empty') {
        visual.titleText.setText(`Pole #${plot.index + 1}`);
        visual.subText.setText('Puste');
      } else if (derived.status === 'needs_water') {
        visual.titleText.setText(crop?.name ?? plot.cropId ?? 'Roślina');
        visual.subText.setText(
          `Etap ${derived.stage + 1}/${crop?.stages ?? 1} • Podlej`
        );
      } else if (derived.status === 'growing') {
        const remaining =
          plot.stageReadyAt !== null ? plot.stageReadyAt - serverNow : 0;
        visual.titleText.setText(crop?.name ?? plot.cropId ?? 'Roślina');
        visual.subText.setText(
          `Etap ${derived.stage + 1}/${crop?.stages ?? 1} • ${formatSeconds(remaining)}`
        );
      } else {
        visual.titleText.setText(crop?.name ?? plot.cropId ?? 'Roślina');
        visual.subText.setText('Gotowe');
      }
    }
  }

  private showActionError(err: unknown, fallback: string): void {
    const actionErr = err as ActionError | undefined;
    const code = actionErr?.code;
    const message =
      (code && ERROR_MESSAGES[code]) || actionErr?.message || fallback;
    this.toast?.show(message, 'error');
  }

  private cleanup(): void {
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers = [];

    this.tickTimer?.remove();
    this.tickTimer = null;
    this.moveMarkerTimer?.remove();
    this.moveMarkerTimer = null;
    this.moveMarker?.destroy();
    this.moveMarker = null;

    this.playersLayer?.clear();
    this.playersLayer = null;

    this.shopPanel?.destroy();
    this.shopPanel = null;
    this.actionBar?.destroy();
    this.actionBar = null;
    this.tooltip?.destroy();
    this.tooltip = null;
    this.hud?.destroy();
    this.hud = null;
    this.toast?.destroy();
    this.toast = null;

    this.connection?.disconnect?.();
    this.connection = null;
    this.plotVisuals.clear();
  }
}