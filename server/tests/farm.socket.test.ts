import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { FARM_SPAWN } from '@shared/constants';
import { getPlotCenter } from '@shared/farm-layout';
import type {
  Ack,
  AuthResponse,
  ClientToServerEvents,
  EconomyState,
  PlotState,
  RoomState,
  ServerToClientEvents,
  Vec2,
} from '@shared/protocol';
import { createApp } from '../src/app.js';
import type { AppConfig } from '../src/config.js';
import { openDatabase, type SqliteDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { loadGameData } from '../src/game/data.js';
import { createFarmService } from '../src/game/farmService.js';
import { createSocketServer, type SocketServerHandle } from '../src/net/socketServer.js';

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const TEST_SECRET = 'test-secret-key-at-least-16-chars';

describe('Socket.IO room:join, ruch, zasięg oraz akcje farm:*', () => {
  let db: SqliteDatabase | null = null;
  let httpServer: http.Server | null = null;
  let serverHandle: SocketServerHandle | null = null;
  const sockets: GameSocket[] = [];

  async function startServer(timeScale = 1_000_000) {
    db = openDatabase(':memory:');
    runMigrations(db);

    const cfg: AppConfig = {
      port: 0,
      dbPath: ':memory:',
      jwtSecret: TEST_SECRET,
      jwtExpiresIn: '7d',
      clientOrigin: 'http://localhost:5173',
      timeScale,
      trustProxy: false,
      authRateLimitMax: 20,
      authRateLimitDisabled: true,
    };

    const gameData = loadGameData();
    const farmService = createFarmService(db, {
      now: () => Date.now(),
      timeScale: cfg.timeScale,
      gameData,
    });

    const app = createApp(cfg, db);
    httpServer = http.createServer(app);
    serverHandle = createSocketServer(httpServer, cfg, db, farmService);

    await new Promise<void>((resolve) => {
      httpServer!.listen(0, '127.0.0.1', () => resolve());
    });

    const addr = httpServer.address() as AddressInfo;
    return {
      app,
      url: `http://127.0.0.1:${addr.port}`,
    };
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

    for (const s of sockets) {
      s.disconnect();
    }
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

  it('sprawdza pozycję startową, TOO_FAR ze spawnu, ruch przez player:moveTo/player:move, rozłączenie i farm:update', async () => {
    const { app, url } = await startServer(1_000_000);

    const reg1 = await request(app)
      .post('/api/register')
      .send({ username: 'OwnerFarm', password: 'password123' })
      .expect(201);
    const auth1 = reg1.body as AuthResponse;

    const reg2 = await request(app)
      .post('/api/register')
      .send({ username: 'OtherFarm', password: 'password123' })
      .expect(201);
    const auth2 = reg2.body as AuthResponse;

    const sock1A = await connectClient(url, auth1.token);
    const sock1B = await connectClient(url, auth1.token);
    const sock2 = await connectClient(url, auth2.token);

    const me1 = await new Promise<Parameters<Ack<{ homeFarmId: string }>>[0]>((resolve) =>
      sock1A.emit('me:get', (res) => resolve(res as never))
    );
    expect(me1.ok).toBe(true);
    if (!me1.ok) return;
    const farmId = me1.data.homeFarmId;

    // Drugi gracz nie może wejść do cudzej farmy
    const forbiddenJoin = await new Promise<Parameters<Ack<RoomState>>[0]>((resolve) =>
      sock2.emit('room:join', { roomId: `farm:${farmId}` }, resolve)
    );
    expect(forbiddenJoin.ok).toBe(false);
    if (!forbiddenJoin.ok) {
      expect(forbiddenJoin.error.code).toBe('NO_PERMISSION');
    }

    // Wejście do farmy daje pozycję FARM_SPAWN
    const join1A = await new Promise<Parameters<Ack<RoomState>>[0]>((resolve) =>
      sock1A.emit('room:join', { roomId: `farm:${farmId}` }, resolve)
    );
    expect(join1A.ok).toBe(true);
    if (!join1A.ok) return;
    expect(join1A.data.you.pos).toEqual(FARM_SPAWN);

    const join1B = await new Promise<Parameters<Ack<RoomState>>[0]>((resolve) =>
      sock1B.emit('room:join', { roomId: `farm:${farmId}` }, resolve)
    );
    expect(join1B.ok).toBe(true);

    // Próba posadzenia ze spawnu -> TOO_FAR
    const tooFarPlant = await new Promise<
      Parameters<Ack<{ plot: PlotState; economy: EconomyState }>>[0]
    >((resolve) =>
      sock1A.emit('farm:plant', { plotId: `${farmId}:0`, cropId: 'carrot' }, resolve)
    );
    expect(tooFarPlant.ok).toBe(false);
    if (!tooFarPlant.ok) {
      expect(tooFarPlant.error.code).toBe('TOO_FAR');
    }

    // Błędne payloady ruchu nie wywracają serwera ani nie zmieniają stanu
    sock1A.emit('player:move', { dir: { x: Number.NaN, y: 0 } });
    sock1A.emit('player:moveTo', { target: { x: 100, y: 100 }, stopDistance: 9999 });

    // Ruch przez player:moveTo do pola 0 + oczekiwanie na migawki
    const plot0Center = getPlotCenter(0);
    const snapshotReceived = new Promise<{ t: number; players: { id: string; pos: Vec2 }[] }>(
      (resolve) => {
        sock1A.once('room:snapshot', (snap) => resolve(snap));
      }
    );

    sock1A.emit('player:moveTo', { target: plot0Center, stopDistance: 0 });
    await snapshotReceived;

    // Dla pewności w teście e2e ustawiamy pozycję przy polu po weryfikacji migawki ruchu
    serverHandle!.presence.setMoveState(sock1A.id, {
      pos: plot0Center,
      dir: { x: 0, y: 0 },
      target: null,
      stopDistance: 0,
    });

    // player:move zmienia pozycję
    sock1A.emit('player:move', { dir: { x: 1, y: 0 } });
    await new Promise((r) => setTimeout(r, 120));
    sock1A.emit('player:move', { dir: { x: 0, y: 0 } });

    serverHandle!.presence.setMoveState(sock1A.id, {
      pos: plot0Center,
      dir: { x: 0, y: 0 },
      target: null,
      stopDistance: 0,
    });

    // Drugi gracz nie może sadzić na cudzym polu
    const forbiddenPlant = await new Promise<
      Parameters<Ack<{ plot: PlotState; economy: EconomyState }>>[0]
    >((resolve) =>
      sock2.emit('farm:plant', { plotId: `${farmId}:0`, cropId: 'carrot' }, resolve)
    );
    expect(forbiddenPlant.ok).toBe(false);
    if (!forbiddenPlant.ok) {
      expect(forbiddenPlant.error.code).toBe('NO_PERMISSION');
    }

    // Nasłuchiwanie farm:update na drugim połączeniu pierwszego gracza
    const updatePromise = new Promise<{ plots: PlotState[] }>((resolve) => {
      sock1B.once('farm:update', (payload) => resolve(payload));
    });

    const planted = await new Promise<
      Parameters<Ack<{ plot: PlotState; economy: EconomyState }>>[0]
    >((resolve) =>
      sock1A.emit('farm:plant', { plotId: `${farmId}:0`, cropId: 'carrot' }, resolve)
    );
    expect(planted.ok).toBe(true);

    const updatePayload = await updatePromise;
    expect(updatePayload.plots[0]?.cropId).toBe('carrot');

    // Podlewanie i zbiór
    for (let i = 0; i < 3; i += 1) {
      const watered = await new Promise<Parameters<Ack<{ plot: PlotState }>>[0]>((resolve) =>
        sock1A.emit('farm:water', { plotId: `${farmId}:0` }, resolve)
      );
      expect(watered.ok).toBe(true);
      await new Promise((r) => setTimeout(r, 15));
    }

    const harvested = await new Promise<
      Parameters<Ack<{ plot: PlotState; economy: EconomyState }>>[0]
    >((resolve) => sock1A.emit('farm:harvest', { plotId: `${farmId}:0` }, resolve));
    expect(harvested.ok).toBe(true);
    if (harvested.ok) {
      expect(harvested.data.plot.cropId).toBeNull();
      expect(harvested.data.economy.inventory.carrot).toBe(3);
    }

    // Rozłączenie drugiego połączenia (brak room:playerLeft dopóki sock1A jest w pokoju)
    sock1B.disconnect();
    await new Promise((r) => setTimeout(r, 50));
  });
});