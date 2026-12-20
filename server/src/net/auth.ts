import type { Socket } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '@shared/protocol';
import { verifyAccessToken } from '../auth/tokens.js';
import { logger } from '../logger.js';

export interface SocketData {
  userId: string;
}

export type AuthenticatedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export function createSocketAuthMiddleware(jwtSecret: string) {
  return (socket: AuthenticatedSocket, next: (err?: Error) => void) => {
    const rawToken = socket.handshake.auth?.token;
    if (typeof rawToken !== 'string' || rawToken.trim() === '') {
      logger.warn('Odrzucono połączenie Socket.IO: brak tokena', { socketId: socket.id });
      next(new Error('NOT_AUTHENTICATED'));
      return;
    }

    const payload = verifyAccessToken(rawToken, jwtSecret);
    if (!payload) {
      logger.warn('Odrzucono połączenie Socket.IO: nieprawidłowy token', { socketId: socket.id });
      next(new Error('NOT_AUTHENTICATED'));
      return;
    }

    socket.data.userId = payload.userId;
    next();
  };
}