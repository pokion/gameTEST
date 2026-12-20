import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  Ack,
  AuthResponse,
  ClientToServerEvents,
  EconomyState,
  ServerToClientEvents,
} from '@shared/protocol';
import { createApp } from '../src/app.js';
import type { AppConfig } from '../src/config.js';
import { openDatabase, type SqliteDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { adjustInventoryItem } from '../src/db/repositories/farmRepo.js';
import { loadGameData } from '../src/game/data.js';
import { createFarmService } from '../src/game/farmService.js';
import { createShopService } from '../src/game/shopService.js';
import { createSocketServer, type SocketServerHandle } from '../src/net/socketServer.js';

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const TEST_SECRET = 'test-secret-key-at-least-16-chars';

describe('Socket.IO shop:buy / shop:sell oraz economy:update', () => {
  let db: SqliteDatabase | null = null;
  let httpServer: http.Server | null = null;
  let serverHandle: SocketServerHandle | null = null;
  const sockets: GameSocket[] = [];

  async function startServer() {
    db = openDatabase(':memory:');
    runMigrations(db);

    const cfg: AppConfig = {
      port: 0,
      dbPath: ':memory:',
      jwtSecret: TEST_SECRET,
      jwtExpiresIn: '7d',
      clientOrigin: 'http://localhost:5173',
      timeScale: 1,
      trustProxy: false,
      authRateLimitMax: 20,
      authRateLimitDisabled: true,
    };

    const gameData = loadGameData();
    const farmService = createFarmService(db, { now: () => Date.now(), timeScale: 1, gameData });
    const shopService = createShopService(db, { gameData, now: () => Date.now() });

    const app = createApp(cfg, db);
    httpServer = http.createServer(app);
    serverHandle = createSocketServer(httpServer, cfg, db, farmService, shopService);

    await new Promise<void>((resolve) => {
      httpServer!.listen(0, '127.0.0.1', () => resolve());
    });

    const addr = httpServer.address() as AddressInfo;
    return { app, url: `http://127.0.0.1:${addr.port}` };
  }

  async function connectClient(url: string, token: string): Promise<GameSocket> {
    const socket: GameSocket = io(url, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });
    sockets.push(socket);

    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', (err) => reject(err));
    });
    return socket;
  }

  afterEach(async () => {
    serverHandle?.movementLoop.stop();
    serverHandle = null;

    for (const s of sockets) s.disconnect();
    sockets.length = 0;

    if (httpServer) {
      await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
      httpServer = null;
    }
    if (db) {
      db.close();
      db = null;
    }
  });

  it('wysyła economy:update do drugiego połączenia tego samego użytkownika po kupnie i sprzedaży', async () => {
    const { app, url } = await startServer();

    const reg = await request(app)
      .post('/api/register')
      .send({ username: 'ShopSocket', password: 'password123' })
      .expect(201);
    const auth = reg.body as AuthResponse;

    const sockA = await connectClient(url, auth.token);
    const sockB = await connectClient(url, auth.token);

    const buyUpdatePromise = new Promise<{ economy: EconomyState }>((resolve) => {
      sockB.once('economy:update', (payload) => resolve(payload));
    });

    const buyRes = await new Promise<Parameters<Ack<{ economy: EconomyState }>>[0]>((resolve) =>
      sockA.emit('shop:buy', { itemId: 'seed_carrot', qty: 2 }, resolve)
    );
    expect(buyRes.ok).toBe(true);
    if (!buyRes.ok) return;
    expect(buyRes.data.economy.coins).toBe(80);

    const buyUpdate = await buyUpdatePromise;
    expect(buyUpdate.economy.coins).toBe(80);
    expect(buyUpdate.economy.inventory.seed_carrot).toBe(7);

    adjustInventoryItem(db!, auth.userId, 'carrot', 2);

    const sellUpdatePromise = new Promise<{ economy: EconomyState }>((resolve) => {
      sockB.once('economy:update', (payload) => resolve(payload));
    });

    const sellRes = await new Promise<Parameters<Ack<{ economy: EconomyState }>>[0]>((resolve) =>
      sockA.emit('shop:sell', { itemId: 'carrot', qty: 2 }, resolve)
    );
    expect(sellRes.ok).toBe(true);
    if (!sellRes.ok) return;
    expect(sellRes.data.economy.coins).toBe(96);

    const sellUpdate = await sellUpdatePromise;
    expect(sellUpdate.economy.coins).toBe(96);
  });
});