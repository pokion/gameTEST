import type { SqliteDatabase } from '../../db/database.js';
import { getUserProfile } from '../../db/repositories/usersRepo.js';
import { logger } from '../../logger.js';
import type { AuthenticatedSocket } from '../auth.js';

export function registerMeHandler(socket: AuthenticatedSocket, db: SqliteDatabase): void {
  socket.on('me:get', (ack) => {
    const userId = socket.data.userId;
    if (!userId) {
      ack({
        ok: false,
        error: { code: 'NOT_AUTHENTICATED', message: 'Brak uwierzytelnienia.' },
      });
      return;
    }

    try {
      const profile = getUserProfile(db, userId);
      if (!profile) {
        ack({
          ok: false,
          error: { code: 'INVALID_STATE', message: 'Nie znaleziono profilu użytkownika.' },
        });
        return;
      }

      ack({
        ok: true,
        data: {
          userId: profile.userId,
          name: profile.username,
          homeFarmId: profile.homeFarmId,
          economy: profile.economy,
        },
      });
    } catch (err) {
      logger.error('Błąd podczas obsługi me:get', {
        userId,
        error: err instanceof Error ? err.message : String(err),
      });
      ack({
        ok: false,
        error: { code: 'INTERNAL', message: 'Wewnętrzny błąd serwera.' },
      });
    }
  });
}