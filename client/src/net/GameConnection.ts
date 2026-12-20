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

export type ServerEventName = keyof ServerToClientEvents;

export type ServerEventPayload<E extends ServerEventName> = Parameters<
  ServerToClientEvents[E]
>[0];

export type ServerEventHandler<E extends ServerEventName> = (
  payload: ServerEventPayload<E>
) => void;

export type MeResponse = Parameters<ClientToServerEvents['me:get']>[0] extends (
  res: infer R
) => void
  ? R extends { ok: true; data: infer D }
    ? D
    : never
  : never;

export interface GameConnection {
  getMe(): Promise<MeResponse>;
  joinRoom(roomId: RoomId): Promise<RoomState>;
  movePlayer(dir: Vec2): Promise<void>;
  moveTo(target: Vec2, stopDistance?: number): void;
  plant(plotId: string, cropId: string): Promise<{ plot: PlotState; economy: EconomyState }>;
  water(plotId: string): Promise<{ plot: PlotState }>;
  harvest(plotId: string): Promise<{ plot: PlotState; economy: EconomyState }>;
  buy(itemId: string, qty: number): Promise<{ economy: EconomyState }>;
  sell(itemId: string, qty: number): Promise<{ economy: EconomyState }>;
  on<E extends ServerEventName>(event: E, handler: ServerEventHandler<E>): () => void;
  disconnect?(): void;
}

export function isActionError(err: unknown): err is ActionError {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as ActionError).code === 'string'
  );
}