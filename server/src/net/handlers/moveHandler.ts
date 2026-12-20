import type { Vec2 } from '@shared/protocol';
import type { AuthenticatedSocket } from '../auth.js';
import type { PresenceRegistry } from '../presence.js';

const MOVE_RATE_LIMIT_WINDOW_MS = 1000;
const MOVE_RATE_LIMIT_MAX_EVENTS = 30;

function isFiniteVec2(value: unknown): value is Vec2 {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { x?: unknown; y?: unknown };
  return (
    typeof candidate.x === 'number' &&
    typeof candidate.y === 'number' &&
    Number.isFinite(candidate.x) &&
    Number.isFinite(candidate.y)
  );
}

function createMoveRateLimiter() {
  const timestamps: number[] = [];

  return (now: number): boolean => {
    while (timestamps.length > 0 && now - timestamps[0]! >= MOVE_RATE_LIMIT_WINDOW_MS) {
      timestamps.shift();
    }

    if (timestamps.length >= MOVE_RATE_LIMIT_MAX_EVENTS) {
      return false;
    }

    timestamps.push(now);
    return true;
  };
}

export function registerMoveHandler(
  socket: AuthenticatedSocket,
  presence: PresenceRegistry
): void {
  const allowEvent = createMoveRateLimiter();

  socket.on('player:move', (payload) => {
    if (!socket.data.userId) return;
    if (!allowEvent(Date.now())) return;

    if (!payload || typeof payload !== 'object' || !isFiniteVec2(payload.dir)) {
      return;
    }

    const roomId = presence.getRoomId(socket.id);
    if (!roomId || !roomId.startsWith('farm:')) return;

    presence.setMoveDir(socket.id, payload.dir);
  });

  socket.on('player:moveTo', (payload) => {
    if (!socket.data.userId) return;
    if (!allowEvent(Date.now())) return;

    if (!payload || typeof payload !== 'object' || !isFiniteVec2(payload.target)) {
      return;
    }

    let stopDistance = 0;
    if (payload.stopDistance !== undefined) {
      if (
        typeof payload.stopDistance !== 'number' ||
        !Number.isFinite(payload.stopDistance) ||
        payload.stopDistance < 0 ||
        payload.stopDistance > 300
      ) {
        return;
      }
      stopDistance = payload.stopDistance;
    }

    const roomId = presence.getRoomId(socket.id);
    if (!roomId || !roomId.startsWith('farm:')) return;

    presence.setMoveTarget(socket.id, payload.target, stopDistance);
  });
}