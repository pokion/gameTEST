import type { RoomId } from '@shared/protocol';
import { getPlotWithOwner } from '../../db/repositories/farmRepo.js';
import type { SqliteDatabase } from '../../db/database.js';
import type { FarmService } from '../../game/farmService.js';
import { logger } from '../../logger.js';
import type { AuthenticatedSocket } from '../auth.js';
import type { PresenceRegistry } from '../presence.js';
import type { GameSocketServer } from '../socketServer.js';

const RATE_LIMIT_WINDOW_MS = 1000;
const RATE_LIMIT_MAX_ACTIONS = 10;

function createActionRateLimiter() {
  const timestamps: number[] = [];

  return (now: number): boolean => {
    while (timestamps.length > 0 && now - timestamps[0]! >= RATE_LIMIT_WINDOW_MS) {
      timestamps.shift();
    }

    if (timestamps.length >= RATE_LIMIT_MAX_ACTIONS) {
      return false;
    }

    timestamps.push(now);
    return true;
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function registerFarmHandler(
  socket: AuthenticatedSocket,
  io: GameSocketServer,
  farmService: FarmService,
  presence: PresenceRegistry,
  db: SqliteDatabase
): void {
  const allowAction = createActionRateLimiter();

  function checkPlotOwnershipBeforePresence(userId: string, plotId: string) {
    const row = getPlotWithOwner(db, plotId);
    if (!row) {
      return { ok: false as const, code: 'INVALID_PAYLOAD' as const };
    }
    if (row.ownerId !== userId) {
      return { ok: false as const, code: 'NO_PERMISSION' as const };
    }
    return { ok: true as const };
  }

  socket.on('farm:plant', (payload, ack) => {
    if (typeof ack !== 'function') return;

    const userId = socket.data.userId;
    if (!userId) {
      ack({ ok: false, error: { code: 'NOT_AUTHENTICATED' } });
      return;
    }

    if (!allowAction(Date.now())) {
      ack({ ok: false, error: { code: 'RATE_LIMITED', message: 'Zbyt wiele akcji.' } });
      return;
    }

    if (
      !payload ||
      typeof payload !== 'object' ||
      !isNonEmptyString(payload.plotId) ||
      !isNonEmptyString(payload.cropId)
    ) {
      ack({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
      return;
    }

    try {
      const ownerCheck = checkPlotOwnershipBeforePresence(userId, payload.plotId);
      if (!ownerCheck.ok) {
        ack({ ok: false, error: { code: ownerCheck.code } });
        return;
      }

      const playerPos = presence.getPosition(socket.id);
      if (!playerPos) {
        ack({ ok: false, error: { code: 'INVALID_STATE', message: 'Gracz nie jest w pokoju.' } });
        return;
      }

      const result = farmService.plant(userId, payload.plotId, payload.cropId, playerPos);
      if (!result.ok) {
        ack({ ok: false, error: { code: result.code } });
        return;
      }

      const roomId: RoomId = `farm:${result.value.farmId}`;
      io.to(roomId).emit('farm:update', { plots: [result.value.plot] });
      io.to(`user:${userId}`).emit('economy:update', { economy: result.value.economy });

      ack({
        ok: true,
        data: {
          plot: result.value.plot,
          economy: result.value.economy,
        },
      });
    } catch (err) {
      logger.error('Błąd podczas obsługi farm:plant', {
        userId,
        error: err instanceof Error ? err.message : String(err),
      });
      ack({ ok: false, error: { code: 'INTERNAL' } });
    }
  });

  socket.on('farm:water', (payload, ack) => {
    if (typeof ack !== 'function') return;

    const userId = socket.data.userId;
    if (!userId) {
      ack({ ok: false, error: { code: 'NOT_AUTHENTICATED' } });
      return;
    }

    if (!allowAction(Date.now())) {
      ack({ ok: false, error: { code: 'RATE_LIMITED', message: 'Zbyt wiele akcji.' } });
      return;
    }

    if (!payload || typeof payload !== 'object' || !isNonEmptyString(payload.plotId)) {
      ack({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
      return;
    }

    try {
      const ownerCheck = checkPlotOwnershipBeforePresence(userId, payload.plotId);
      if (!ownerCheck.ok) {
        ack({ ok: false, error: { code: ownerCheck.code } });
        return;
      }

      const playerPos = presence.getPosition(socket.id);
      if (!playerPos) {
        ack({ ok: false, error: { code: 'INVALID_STATE', message: 'Gracz nie jest w pokoju.' } });
        return;
      }

      const result = farmService.water(userId, payload.plotId, playerPos);
      if (!result.ok) {
        ack({ ok: false, error: { code: result.code } });
        return;
      }

      const roomId: RoomId = `farm:${result.value.farmId}`;
      io.to(roomId).emit('farm:update', { plots: [result.value.plot] });

      ack({
        ok: true,
        data: {
          plot: result.value.plot,
        },
      });
    } catch (err) {
      logger.error('Błąd podczas obsługi farm:water', {
        userId,
        error: err instanceof Error ? err.message : String(err),
      });
      ack({ ok: false, error: { code: 'INTERNAL' } });
    }
  });

  socket.on('farm:harvest', (payload, ack) => {
    if (typeof ack !== 'function') return;

    const userId = socket.data.userId;
    if (!userId) {
      ack({ ok: false, error: { code: 'NOT_AUTHENTICATED' } });
      return;
    }

    if (!allowAction(Date.now())) {
      ack({ ok: false, error: { code: 'RATE_LIMITED', message: 'Zbyt wiele akcji.' } });
      return;
    }

    if (!payload || typeof payload !== 'object' || !isNonEmptyString(payload.plotId)) {
      ack({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
      return;
    }

    try {
      const ownerCheck = checkPlotOwnershipBeforePresence(userId, payload.plotId);
      if (!ownerCheck.ok) {
        ack({ ok: false, error: { code: ownerCheck.code } });
        return;
      }

      const playerPos = presence.getPosition(socket.id);
      if (!playerPos) {
        ack({ ok: false, error: { code: 'INVALID_STATE', message: 'Gracz nie jest w pokoju.' } });
        return;
      }

      const result = farmService.harvest(userId, payload.plotId, playerPos);
      if (!result.ok) {
        ack({ ok: false, error: { code: result.code } });
        return;
      }

      const roomId: RoomId = `farm:${result.value.farmId}`;
      io.to(roomId).emit('farm:update', { plots: [result.value.plot] });
      io.to(`user:${userId}`).emit('economy:update', { economy: result.value.economy });

      ack({
        ok: true,
        data: {
          plot: result.value.plot,
          economy: result.value.economy,
        },
      });
    } catch (err) {
      logger.error('Błąd podczas obsługi farm:harvest', {
        userId,
        error: err instanceof Error ? err.message : String(err),
      });
      ack({ ok: false, error: { code: 'INTERNAL' } });
    }
  });
}