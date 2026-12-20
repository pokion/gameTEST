import type { ShopService } from '../../game/shopService.js';
import { logger } from '../../logger.js';
import type { AuthenticatedSocket } from '../auth.js';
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

export function registerShopHandler(
  socket: AuthenticatedSocket,
  io: GameSocketServer,
  shopService: ShopService
): void {
  const allowAction = createActionRateLimiter();

  socket.on('shop:buy', (payload, ack) => {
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
      !isNonEmptyString(payload.itemId) ||
      typeof payload.qty !== 'number'
    ) {
      ack({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
      return;
    }

    try {
      const result = shopService.buy(userId, payload.itemId, payload.qty);
      if (!result.ok) {
        ack({ ok: false, error: { code: result.code } });
        return;
      }

      io.to(`user:${userId}`).emit('economy:update', { economy: result.value });
      ack({ ok: true, data: { economy: result.value } });
    } catch (err) {
      logger.error('Błąd podczas obsługi shop:buy', {
        userId,
        error: err instanceof Error ? err.message : String(err),
      });
      ack({ ok: false, error: { code: 'INTERNAL' } });
    }
  });

  socket.on('shop:sell', (payload, ack) => {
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
      !isNonEmptyString(payload.itemId) ||
      typeof payload.qty !== 'number'
    ) {
      ack({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
      return;
    }

    try {
      const result = shopService.sell(userId, payload.itemId, payload.qty);
      if (!result.ok) {
        ack({ ok: false, error: { code: result.code } });
        return;
      }

      io.to(`user:${userId}`).emit('economy:update', { economy: result.value });
      ack({ ok: true, data: { economy: result.value } });
    } catch (err) {
      logger.error('Błąd podczas obsługi shop:sell', {
        userId,
        error: err instanceof Error ? err.message : String(err),
      });
      ack({ ok: false, error: { code: 'INTERNAL' } });
    }
  });
}