import { io, type Socket } from 'socket.io-client';
import type {
  ActionError,
  ClientToServerEvents,
  EconomyState,
  PlotState,
  RoomId,
  RoomState,
  ServerToClientEvents,
  Vec2,
} from '@shared/protocol';
import { SERVER_URL } from '../env';
import type {
  GameConnection,
  MeResponse,
  ServerEventHandler,
  ServerEventName,
} from './GameConnection';

type AckResult<T> = { ok: true; data: T } | { ok: false; error: ActionError };

function ackToPromise<T>(
  invoke: (cb: (res: AckResult<T>) => void) => void
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    invoke((res) => {
      if (res.ok) {
        resolve(res.data);
      } else {
        reject(res.error);
      }
    });
  });
}

export class SocketConnection implements GameConnection {
  private readonly socket: Socket<ServerToClientEvents, ClientToServerEvents>;

  constructor(token: string, url: string = SERVER_URL) {
    this.socket = io(url, {
      auth: { token },
      reconnection: true,
    });
  }

  getMe(): Promise<MeResponse> {
    return ackToPromise<MeResponse>((cb) => {
      this.socket.emit('me:get', cb);
    });
  }

  joinRoom(roomId: RoomId): Promise<RoomState> {
    return ackToPromise<RoomState>((cb) => {
      this.socket.emit('room:join', { roomId }, cb);
    });
  }

  movePlayer(dir: Vec2): Promise<void> {
    this.socket.emit('player:move', { dir });
    return Promise.resolve();
  }

  moveTo(target: Vec2, stopDistance?: number): void {
    this.socket.emit('player:moveTo', { target, stopDistance });
  }

  plant(
    plotId: string,
    cropId: string
  ): Promise<{ plot: PlotState; economy: EconomyState }> {
    return ackToPromise<{ plot: PlotState; economy: EconomyState }>((cb) => {
      this.socket.emit('farm:plant', { plotId, cropId }, cb);
    });
  }

  water(plotId: string): Promise<{ plot: PlotState }> {
    return ackToPromise<{ plot: PlotState }>((cb) => {
      this.socket.emit('farm:water', { plotId }, cb);
    });
  }

  harvest(
    plotId: string
  ): Promise<{ plot: PlotState; economy: EconomyState }> {
    return ackToPromise<{ plot: PlotState; economy: EconomyState }>((cb) => {
      this.socket.emit('farm:harvest', { plotId }, cb);
    });
  }

  buy(itemId: string, qty: number): Promise<{ economy: EconomyState }> {
    return ackToPromise<{ economy: EconomyState }>((cb) => {
      this.socket.emit('shop:buy', { itemId, qty }, cb);
    });
  }

  sell(itemId: string, qty: number): Promise<{ economy: EconomyState }> {
    return ackToPromise<{ economy: EconomyState }>((cb) => {
      this.socket.emit('shop:sell', { itemId, qty }, cb);
    });
  }

  on<E extends ServerEventName>(
    event: E,
    handler: ServerEventHandler<E>
  ): () => void {
    const listener = ((payload: Parameters<ServerToClientEvents[E]>[0]) => {
      (handler as (p: typeof payload) => void)(payload);
    }) as ServerToClientEvents[E];

    (
      this.socket as unknown as {
        on: (ev: string, fn: (...args: unknown[]) => void) => void;
        off: (ev: string, fn: (...args: unknown[]) => void) => void;
      }
    ).on(event, listener as (...args: unknown[]) => void);

    return () => {
      (
        this.socket as unknown as {
          off: (ev: string, fn: (...args: unknown[]) => void) => void;
        }
      ).off(event, listener as (...args: unknown[]) => void);
    };
  }

  onEconomyUpdate(handler: (economy: EconomyState) => void): () => void {
    return this.on('economy:update', ({ economy }) => handler(economy));
  }

  onConnectError(handler: (message: string) => void): () => void {
    const listener = (err: Error) => handler(err.message);
    this.socket.on('connect_error', listener);
    return () => {
      this.socket.off('connect_error', listener);
    };
  }

  onDisconnect(handler: (reason: string) => void): () => void {
    const listener = (reason: string) => handler(reason);
    this.socket.on('disconnect', listener);
    return () => {
      this.socket.off('disconnect', listener);
    };
  }

  onReconnect(handler: () => void): () => void {
    const manager = this.socket.io;
    const listener = () => handler();
    manager.on('reconnect', listener);
    return () => {
      manager.off('reconnect', listener);
    };
  }

  disconnect(): void {
    this.socket.disconnect();
  }
}