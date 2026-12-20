import type { RoomId, RoomState } from '@shared/protocol';
import type { SqliteDatabase } from '../../db/database.js';
import { getFarmById, getPlotsByFarmId } from '../../db/repositories/farmRepo.js';
import { getUserProfile } from '../../db/repositories/usersRepo.js';
import { logger } from '../../logger.js';
import type { AuthenticatedSocket } from '../auth.js';
import type { PresenceRegistry } from '../presence.js';

function isValidRoomId(value: unknown): value is RoomId {
  if (typeof value !== 'string') return false;
  if (value === 'town') return true;
  if (value.startsWith('farm:')) {
    const farmId = value.slice('farm:'.length);
    return farmId.trim().length > 0;
  }
  return false;
}

export function registerRoomHandler(
  socket: AuthenticatedSocket,
  db: SqliteDatabase,
  presence: PresenceRegistry
): void {
  socket.on('room:join', (payload, ack) => {
    if (typeof ack !== 'function') return;

    const userId = socket.data.userId;
    if (!userId) {
      ack({ ok: false, error: { code: 'NOT_AUTHENTICATED' } });
      return;
    }

    if (!payload || typeof payload !== 'object' || !isValidRoomId(payload.roomId)) {
      ack({
        ok: false,
        error: { code: 'INVALID_PAYLOAD', message: 'Nieprawidłowy identyfikator pokoju.' },
      });
      return;
    }

    const roomId = payload.roomId;

    if (roomId === 'town') {
      ack({
        ok: false,
        error: { code: 'NO_PERMISSION', message: 'Miasto jest niedostępne w tym etapie.' },
      });
      return;
    }

    try {
      const farmId = roomId.slice('farm:'.length);
      const farm = getFarmById(db, farmId);
      if (!farm) {
        ack({
          ok: false,
          error: { code: 'UNKNOWN_ROOM', message: 'Farma nie istnieje.' },
        });
        return;
      }

      if (farm.ownerId !== userId) {
        ack({
          ok: false,
          error: { code: 'NO_PERMISSION', message: 'Brak dostępu do cudzej farmy.' },
        });
        return;
      }

      const profile = getUserProfile(db, userId);
      if (!profile) {
        ack({
          ok: false,
          error: { code: 'INVALID_STATE', message: 'Nie znaleziono profilu użytkownika.' },
        });
        return;
      }

      const previousRoomId = presence.getRoomId(socket.id);
      if (previousRoomId && previousRoomId !== roomId) {
        void socket.leave(previousRoomId);
      }

      void socket.join(roomId);

      const startPos = { x: 0, y: 0 };
      const joined = presence.joinRoom(socket.id, userId, profile.username, roomId, startPos);

      if (joined.previousRoomId && joined.previousRoomId !== roomId && joined.leftUser) {
        socket.to(joined.previousRoomId).emit('room:playerLeft', { id: userId });
      }

      const players = presence.getOtherPlayersInRoom(roomId, userId);
      if (!players.some((p) => p.id === userId) && !presence.hasUserInRoom(roomId, userId)) {
        // już dodany w presence
      }

      const wasAlreadyInRoom =
        joined.previousRoomId === roomId ||
        players.some((p) => p.id === userId);

      if (!wasAlreadyInRoom) {
        socket.to(roomId).emit('room:playerJoined', {
          id: userId,
          name: profile.username,
          pos: startPos,
        });
      }

      const plots = getPlotsByFarmId(db, farm.id);
      const now = Date.now();

      const roomState: RoomState = {
        roomId,
        serverTime: now,
        you: {
          id: userId,
          name: profile.username,
          pos: startPos,
        },
        players,
        farm: {
          farmId: farm.id,
          ownerId: farm.ownerId,
          type: farm.type,
          expansionLevel: farm.expansionLevel,
          plots,
        },
      };

      ack({ ok: true, data: roomState });
    } catch (err) {
      logger.error('Błąd podczas obsługi room:join', {
        userId,
        roomId,
        error: err instanceof Error ? err.message : String(err),
      });
      ack({
        ok: false,
        error: { code: 'INTERNAL', message: 'Wewnętrzny błąd serwera.' },
      });
    }
  });
}