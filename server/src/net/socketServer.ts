import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '@shared/protocol';
import type { AppConfig } from '../config.js';
import type { SqliteDatabase } from '../db/database.js';
import type { FarmService } from '../game/farmService.js';
import type { ShopService } from '../game/shopService.js';
import { logger } from '../logger.js';
import { createSocketAuthMiddleware, type SocketData } from './auth.js';
import { registerFarmHandler } from './handlers/farmHandler.js';
import { registerMeHandler } from './handlers/meHandler.js';
import { registerMoveHandler } from './handlers/moveHandler.js';
import { registerRoomHandler } from './handlers/roomHandler.js';
import { registerShopHandler } from './handlers/shopHandler.js';
import { createMovementLoop, type MovementLoop } from './movementLoop.js';
import { PresenceRegistry } from './presence.js';

export type GameSocketServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export interface SocketServerHandle {
  io: GameSocketServer;
  presence: PresenceRegistry;
  movementLoop: MovementLoop;
}

export function createSocketServer(
  httpServer: HttpServer,
  appConfig: AppConfig,
  db: SqliteDatabase,
  farmService: FarmService,
  shopService?: ShopService
): SocketServerHandle {
  const io: GameSocketServer = new Server(httpServer, {
    cors: {
      origin: appConfig.clientOrigin,
      credentials: true,
    },
  });

  const presence = new PresenceRegistry();
  const movementLoop = createMovementLoop({ presence, io });

  io.use(createSocketAuthMiddleware(appConfig.jwtSecret));

  io.on('connection', (socket) => {
    const userId = socket.data.userId;
    if (userId) {
      void socket.join(`user:${userId}`);
    }

    logger.info('Klient połączony z Socket.IO', {
      socketId: socket.id,
      userId,
      remoteAddress: socket.handshake.address,
    });

    registerMeHandler(socket, db);
    registerRoomHandler(socket, db, presence);
    registerMoveHandler(socket, presence);
    registerFarmHandler(socket, io, farmService, presence, db);
    if (shopService) {
      registerShopHandler(socket, io, shopService);
    }

    socket.on('disconnect', (reason) => {
      const left = presence.leaveSocket(socket.id);
      if (left.entry && left.leftUser) {
        socket.to(left.entry.roomId).emit('room:playerLeft', { id: left.entry.userId });
      }

      logger.info('Klient rozłączony z Socket.IO', {
        socketId: socket.id,
        userId: socket.data.userId,
        reason,
      });
    });
  });

  movementLoop.start();

  return { io, presence, movementLoop };
}