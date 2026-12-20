export type Vec2 = { x: number; y: number };

export type RoomId = 'town' | `farm:${string}`;

export type ErrorCode =
  | 'INVALID_PAYLOAD'
  | 'NOT_AUTHENTICATED'
  | 'NO_PERMISSION'
  | 'NOT_ENOUGH_MONEY'
  | 'NOT_ENOUGH_ITEMS'
  | 'PLOT_OCCUPIED'
  | 'PLOT_EMPTY'
  | 'TIMER_NOT_READY'
  | 'UNKNOWN_ITEM'
  | 'UNKNOWN_ROOM'
  | 'RATE_LIMITED'
  | 'INTERNAL'
  | 'INVALID_STATE'
  | 'TOO_FAR'
  | 'USERNAME_TAKEN'
  | 'INVALID_CREDENTIALS';

export interface ActionError {
  code: ErrorCode;
  message?: string;
}

export type Ack<T> = (
  res: { ok: true; data: T } | { ok: false; error: ActionError }
) => void;

// ---------- REST (Express) ----------
// POST /api/register i POST /api/login
// Błąd: status 4xx z ciałem { error: ErrorCode, message?: string }
export interface AuthRequest { username: string; password: string }
export interface AuthResponse { token: string; userId: string; username: string }

// ---------- Stan gry ----------
export type Inventory = Record<string, number>; // itemId -> ilość
export interface EconomyState { coins: number; inventory: Inventory }

// Stan surowy zapisany w bazie. Status wyliczasz funkcją derivePlotStatus.
// stage: indeks bieżącego etapu (0-based).
// stageReadyAt: unix ms końca bieżącego etapu; null = czeka na podlanie.
export interface PlotState {
  id: string;                 // `${farmId}:${index}`
  index: number;
  cropId: string | null;
  stage: number;
  stageReadyAt: number | null;
}

export type PlotStatus = 'empty' | 'needs_water' | 'growing' | 'ready';

export interface PlayerState { id: string; name: string; pos: Vec2 }

export interface FarmState {
  farmId: string;
  ownerId: string;
  type: string;               // np. 'summer'
  expansionLevel: number;     // 0-5
  plots: PlotState[];
}

export interface RoomState {
  roomId: RoomId;
  serverTime: number;         // unix ms, do wyliczenia różnicy zegarów
  you: PlayerState;
  players: PlayerState[];     // inni gracze w pokoju
  farm?: FarmState;           // tylko dla pokoi farm
}

// ---------- Socket.IO ----------
// Handshake: io(url, { auth: { token } }). Zły token: connect_error z message 'NOT_AUTHENTICATED'.
// Etap 1: gracz może wejść tylko do swojej farmy (inaczej NO_PERMISSION).
export interface ClientToServerEvents {
  'me:get': (ack: Ack<{ userId: string; name: string; homeFarmId: string; economy: EconomyState }>) => void;
  'room:join': (p: { roomId: RoomId }, ack: Ack<RoomState>) => void;
  'player:move': (p: { dir: Vec2 }) => void; // wektor znormalizowany, {0,0} = stop
  'player:moveTo': (p: { target: Vec2; stopDistance?: number }) => void; // idź do punktu i zatrzymaj się stopDistance przed nim
  'farm:plant': (p: { plotId: string; cropId: string }, ack: Ack<{ plot: PlotState; economy: EconomyState }>) => void;
  'farm:water': (p: { plotId: string }, ack: Ack<{ plot: PlotState }>) => void;
  'farm:harvest': (p: { plotId: string }, ack: Ack<{ plot: PlotState; economy: EconomyState }>) => void;
  'shop:buy': (p: { itemId: string; qty: number }, ack: Ack<{ economy: EconomyState }>) => void;
  'shop:sell': (p: { itemId: string; qty: number }, ack: Ack<{ economy: EconomyState }>) => void;
}

export interface ServerToClientEvents {
  'room:playerJoined': (p: PlayerState) => void;
  'room:playerLeft': (p: { id: string }) => void;
  'room:snapshot': (p: { t: number; players: { id: string; pos: Vec2 }[] }) => void;
  'farm:update': (p: { plots: PlotState[] }) => void; // do wszystkich w pokoju farmy
  'economy:update': (p: { economy: EconomyState }) => void; // do wszystkich połączeń tego użytkownika
}