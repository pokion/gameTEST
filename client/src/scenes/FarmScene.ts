import Phaser from 'phaser';
import type { CropDef } from '@shared/data-types';
import { derivePlotStatus } from '@shared/plot-logic';
import type { ActionError, PlotState, PlotStatus, RoomId } from '@shared/protocol';
import cropsData from '@shared/data/crops.json';
import { USE_MOCK } from '../env';
import { createConnection } from '../net/createConnection';
import type { GameConnection } from '../net/GameConnection';
import { SocketConnection } from '../net/SocketConnection';
import { gameState } from '../state/gameState';
import { createHud, type HudController } from '../ui/hud';
import { createPlotMenu, type PlotMenuController } from '../ui/plotMenu';
import { createToastController, type ToastController } from '../ui/toast';
import { TOKEN_STORAGE_KEY, USERNAME_STORAGE_KEY } from './LoginScene';

const CROPS_BY_ID = new Map<string, CropDef>(
  (cropsData as CropDef[]).map((crop) => [crop.id, crop])
);

const COLS = 3;
const ROWS = 2;
const PLOT_W = 220;
const PLOT_H = 135;
const GAP_X = 28;
const GAP_Y = 26;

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
  INTERNAL: 'Błąd serwera.',
};

interface PlotVisual {
  rect: Phaser.GameObjects.Rectangle;
  titleText: Phaser.GameObjects.Text;
  subText: Phaser.GameObjects.Text;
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

export class FarmScene extends Phaser.Scene {
  private token = '';
  private connection: GameConnection | null = null;
  private hud: HudController | null = null;
  private plotMenu: PlotMenuController | null = null;
  private toast: ToastController | null = null;

  private unsubscribeNet: (() => void) | null = null;
  private unsubscribeConnectError: (() => void) | null = null;
  private unsubscribeDisconnect: (() => void) | null = null;
  private unsubscribeReconnect: (() => void) | null = null;
  private unsubscribeState: (() => void) | null = null;
  private tickTimer: Phaser.Time.TimerEvent | null = null;

  private readonly plotVisuals = new Map<string, PlotVisual>();
  private selectedPlotId: string | null = null;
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
    this.hud = createHud(uiRoot, {
      showLogout: !USE_MOCK,
      onLogout: () => this.handleLogout(),
    });
    this.plotMenu = createPlotMenu(uiRoot, {
      onPlant: (plotId, cropId) => void this.handlePlant(plotId, cropId),
      onWater: (plotId) => void this.handleWater(plotId),
      onHarvest: (plotId) => void this.handleHarvest(plotId),
    });

    this.add
      .text(this.scale.width / 2, 42, 'Moja farma', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '28px',
        color: '#e8f5e9',
      })
      .setOrigin(0.5);

    this.input.on(
      'pointerdown',
      (
        _pointer: Phaser.Input.Pointer,
        currentlyOver: Phaser.GameObjects.GameObject[]
      ) => {
        if (currentlyOver.length === 0) {
          this.plotMenu?.close();
          this.selectedPlotId = null;
        }
      }
    );

    this.unsubscribeState = gameState.subscribe((snapshot) => {
      this.hud?.update(snapshot.economy);
      this.rebuildPlotGrid(snapshot.plots);
      this.refreshPlotVisuals();
    });

    this.tickTimer = this.time.addEvent({
      delay: 1000,
      loop: true,
      callback: () => this.refreshPlotVisuals(),
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.cleanup());

    void this.bootstrap();
  }

  private async bootstrap(): Promise<void> {
    const conn = createConnection(this.token);
    this.connection = conn;

    this.unsubscribeNet = conn.on('farm:update', ({ plots }) => {
      gameState.setPlots(plots);
    });

    if (conn instanceof SocketConnection) {
      this.unsubscribeConnectError = conn.onConnectError((message) => {
        if (this.isLoggingOut) return;
        if (message === 'NOT_AUTHENTICATED') {
          this.clearAuthAndReturnToLogin(
            'Sesja wygasła lub brak autoryzacji. Zaloguj się ponownie.'
          );
        }
      });

      this.unsubscribeDisconnect = conn.onDisconnect(() => {
        if (this.isLoggingOut) return;
        this.toast?.show('Utracono połączenie...', 'error', 5000);
      });

      this.unsubscribeReconnect = conn.onReconnect(() => {
        if (this.isLoggingOut) return;
        this.toast?.show('Połączono ponownie.', 'info', 2500);
        void this.syncSessionState();
      });
    }

    await this.syncSessionState();
  }

  private async syncSessionState(): Promise<void> {
    if (!this.connection || this.isSyncing || this.isLoggingOut) return;
    this.isSyncing = true;

    try {
      const me = await this.connection.getMe();
      gameState.setEconomy(me.economy);

      const farmRoomId: RoomId = me.homeFarmId.startsWith('farm:')
        ? (me.homeFarmId as RoomId)
        : (`farm:${me.homeFarmId}` as RoomId);

      const roomState = await this.connection.joinRoom(farmRoomId);
      gameState.syncServerTime(roomState.serverTime);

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

    const gridW = COLS * PLOT_W + (COLS - 1) * GAP_X;
    const gridH = ROWS * PLOT_H + (ROWS - 1) * GAP_Y;
    const startX = (this.scale.width - gridW) / 2 + PLOT_W / 2;
    const startY = (this.scale.height - gridH) / 2 + PLOT_H / 2 + 24;

    plots.forEach((plot, i) => {
      const col = plot.index % COLS;
      const row = Math.floor(plot.index / COLS);
      const x =
        startX + (col >= 0 && col < COLS ? col : i % COLS) * (PLOT_W + GAP_X);
      const y =
        startY +
        (row >= 0 && row < ROWS ? row : Math.floor(i / COLS)) *
          (PLOT_H + GAP_Y);

      const rect = this.add
        .rectangle(x, y, PLOT_W, PLOT_H, STATUS_COLORS.empty, 0.95)
        .setStrokeStyle(3, 0xa5d6a7)
        .setInteractive({ useHandCursor: true });

      const titleText = this.add
        .text(x, y - 16, '', {
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '20px',
          fontStyle: 'bold',
          color: '#ffffff',
          align: 'center',
        })
        .setOrigin(0.5);

      const subText = this.add
        .text(x, y + 18, '', {
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '15px',
          color: '#f1f8e9',
          align: 'center',
        })
        .setOrigin(0.5);

      rect.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        pointer.event?.stopPropagation();
        this.selectedPlotId = plot.id;
        const snapshot = gameState.getSnapshot();
        const currentPlot = snapshot.plots.find((p) => p.id === plot.id);
        if (!currentPlot) return;

        const serverNow = Date.now() + snapshot.serverTimeOffset;
        const nativeEvent = pointer.event as MouseEvent | undefined;
        this.plotMenu?.open({
          plot: currentPlot,
          economy: snapshot.economy,
          serverNow,
          clientX: nativeEvent?.clientX ?? window.innerWidth / 2,
          clientY: nativeEvent?.clientY ?? window.innerHeight / 2,
        });
      });

      this.plotVisuals.set(plot.id, { rect, titleText, subText });
    });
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
          `Etap ${derived.stage + 1}/${crop?.stages ?? 1} • Wymaga podlania`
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
        visual.subText.setText('Gotowe do zbioru');
      }

      if (this.selectedPlotId === plot.id && this.plotMenu?.isOpen()) {
        this.plotMenu.refresh(plot, snapshot.economy, serverNow);
      }
    }
  }

  private async handlePlant(plotId: string, cropId: string): Promise<void> {
    if (!this.connection) return;
    try {
      const res = await this.connection.plant(plotId, cropId);
      gameState.setEconomy(res.economy);
      const plots = gameState.plotList.map((p) =>
        p.id === res.plot.id ? res.plot : p
      );
      gameState.setPlots(plots);
    } catch (err) {
      this.showActionError(err, 'Nie udało się posadzić rośliny.');
    }
  }

  private async handleWater(plotId: string): Promise<void> {
    if (!this.connection) return;
    try {
      const res = await this.connection.water(plotId);
      const plots = gameState.plotList.map((p) =>
        p.id === res.plot.id ? res.plot : p
      );
      gameState.setPlots(plots);
    } catch (err) {
      this.showActionError(err, 'Nie udało się podlać pola.');
    }
  }

  private async handleHarvest(plotId: string): Promise<void> {
    if (!this.connection) return;
    try {
      const res = await this.connection.harvest(plotId);
      gameState.setEconomy(res.economy);
      const plots = gameState.plotList.map((p) =>
        p.id === res.plot.id ? res.plot : p
      );
      gameState.setPlots(plots);
    } catch (err) {
      this.showActionError(err, 'Nie udało się zebrać plonu.');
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
    this.unsubscribeNet?.();
    this.unsubscribeNet = null;
    this.unsubscribeConnectError?.();
    this.unsubscribeConnectError = null;
    this.unsubscribeDisconnect?.();
    this.unsubscribeDisconnect = null;
    this.unsubscribeReconnect?.();
    this.unsubscribeReconnect = null;
    this.unsubscribeState?.();
    this.unsubscribeState = null;
    this.tickTimer?.remove();
    this.tickTimer = null;
    this.plotMenu?.destroy();
    this.plotMenu = null;
    this.hud?.destroy();
    this.hud = null;
    this.toast?.destroy();
    this.toast = null;
    this.connection?.disconnect?.();
    this.connection = null;
    this.plotVisuals.clear();
  }
}