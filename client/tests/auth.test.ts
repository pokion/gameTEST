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
import { signAccessToken } from '../src/auth/tokens.js';
import { createApp } from '../src/app.js';
import type { AppConfig } from '../src/config.js';
import { openDatabase, type SqliteDatabase } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { createSocketServer } from '../src/net/socketServer.js';
import { createFarmService } from '../src/game/farmService.js';
import { loadGameData } from '../src/game/data.js';

const TEST_JWT_SECRET = 'test-secret-key-at-least-16-chars';

function createTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 0,
    dbPath: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtExpiresIn: '7d',
    clientOrigin: 'http://localhost:5173',
    timeScale: 1,
    trustProxy: false,
    authRateLimitMax: 20,
    authRateLimitDisabled: true,
    ...overrides,
  };
}

describe('uwierzytelnianie REST, JWT, Socket.IO i me:get', () => {
  let db: SqliteDatabase | null = null;
  let httpServer: http.Server | null = null;
  const openSockets: Socket[] = [];

  async function startTestServer(cfg: AppConfig) {
    db = openDatabase(':memory:');
    runMigrations(db);
    const app = createApp(cfg, db);
    httpServer = http.createServer(app);
    const farmService = createFarmService(db, {
      now: () => Date.now(),
      timeScale: cfg.timeScale,
      gameData: loadGameData(),
    });
    createSocketServer(httpServer, cfg, db, farmService);

    await new Promise<void>((resolve) => {
      httpServer!.listen(0, '127.0.0.1', () => resolve());
    });

    const address = httpServer.address() as AddressInfo;
    return {
      app,
      db,
      url: `http://127.0.0.1:${address.port}`,
    };
  }

  afterEach(async () => {
    for (const socket of openSockets) {
      socket.disconnect();
    }
    openSockets.length = 0;

    if (httpServer) {
      await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
      httpServer = null;
    }

    if (db) {
      db.close();
      db = null;
    }
  });

  it('rejestruje użytkownika, tworzy farmę z 6 polami, 100 monetami i 5 nasionami marchwi', async () => {
    const cfg = createTestConfig();
    const { app, db: testDb } = await startTestServer(cfg);

    const res = await request(app)
      .post('/api/register')
      .send({ username: 'Farmer_One', password: 'password123' })
      .expect(201);

    const body = res.body as AuthResponse;
    expect(typeof body.token).toBe('string');
    expect(typeof body.userId).toBe('string');
    expect(body.username).toBe('Farmer_One');

    const wallet = testDb
      .prepare<[string], { coins: number }>('SELECT coins FROM wallets WHERE user_id = ?')
      .get(body.userId);
    expect(wallet?.coins).toBe(100);

    const inventoryRow = testDb
      .prepare<[string, string], { qty: number }>(
        'SELECT qty FROM inventory WHERE user_id = ? AND item_id = ?'
      )
      .get(body.userId, 'seed_carrot');
    expect(inventoryRow?.qty).toBe(5);

    const farm = testDb
      .prepare<[string], { id: string; type: string }>('SELECT id, type FROM farms WHERE owner_id = ?')
      .get(body.userId);
    expect(farm?.type).toBe('summer');

    const plots = testDb
      .prepare<[string], { id: string; idx: number; crop_id: string | null }>(
        'SELECT id, idx, crop_id FROM plots WHERE farm_id = ? ORDER BY idx ASC'
      )
      .all(farm!.id);
    expect(plots).toHaveLength(6);
    expect(plots.map((p) => p.idx)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(plots.every((p) => p.crop_id === null)).toBe(true);
  });

  it('odrzuca duplikat nazwy różniący się wielkością liter kodem 409 USERNAME_TAKEN', async () => {
    const cfg = createTestConfig();
    const { app } = await startTestServer(cfg);

    await request(app)
      .post('/api/register')
      .send({ username: 'TownFarmer', password: 'password123' })
      .expect(201);

    const dupRes = await request(app)
      .post('/api/register')
      .send({ username: 'townfarmer', password: 'password123' })
      .expect(409);

    expect(dupRes.body.error).toBe('USERNAME_TAKEN');
  });

  it('waliduje format wejścia kodem 400 INVALID_PAYLOAD', async () => {
    const cfg = createTestConfig();
    const { app } = await startTestServer(cfg);

    await request(app)
      .post('/api/register')
      .send({ username: 'a!', password: 'password123' })
      .expect(400)
      .expect((r) => expect(r.body.error).toBe('INVALID_PAYLOAD'));

    await request(app)
      .post('/api/register')
      .send({ username: 'valid_user', password: '123' })
      .expect(400)
      .expect((r) => expect(r.body.error).toBe('INVALID_PAYLOAD'));
  });

  it('obsługuje logowanie poprawne i błędne (401 INVALID_CREDENTIALS)', async () => {
    const cfg = createTestConfig();
    const { app } = await startTestServer(cfg);

    const reg = await request(app)
      .post('/api/register')
      .send({ username: 'LoginUser', password: 'secretPassword1' })
      .expect(201);

    const okLogin = await request(app)
      .post('/api/login')
      .send({ username: 'loginuser', password: 'secretPassword1' })
      .expect(200);
    expect((okLogin.body as AuthResponse).userId).toBe((reg.body as AuthResponse).userId);

    const badPass = await request(app)
      .post('/api/login')
      .send({ username: 'LoginUser', password: 'wrongPassword' })
      .expect(401);
    expect(badPass.body.error).toBe('INVALID_CREDENTIALS');

    const unknownUser = await request(app)
      .post('/api/login')
      .send({ username: 'NoSuchUser', password: 'wrongPassword' })
      .expect(401);
    expect(unknownUser.body.error).toBe('INVALID_CREDENTIALS');
  });

  it('odrzuca połączenie Socket.IO bez tokena, z błędnym sekretem oraz z tokenem wygasłym', async () => {
    const cfg = createTestConfig();
    const { app, url } = await startTestServer(cfg);

    const reg = await request(app)
      .post('/api/register')
      .send({ username: 'SocketFarmer', password: 'password123' })
      .expect(201);
    const { userId } = reg.body as AuthResponse;

    const connectExpectFail = async (token?: string) => {
      const socket = io(url, {
        auth: token ? { token } : {},
        transports: ['websocket'],
        reconnection: false,
      });
      openSockets.push(socket);

      const errMessage = await new Promise<string>((resolve) => {
        socket.on('connect_error', (err) => resolve(err.message));
      });
      expect(errMessage).toBe('NOT_AUTHENTICATED');
    };

    await connectExpectFail(undefined);

    const wrongSecretToken = signAccessToken(userId, 'different-secret-key-123456', '7d');
    await connectExpectFail(wrongSecretToken);

    const expiredToken = signAccessToken(userId, TEST_JWT_SECRET, '-1s');
    await connectExpectFail(expiredToken);
  });

  it('pozwala połączyć się z poprawnym tokenem i zwraca profil oraz ekonomię w me:get', async () => {
    const cfg = createTestConfig();
    const { app, url } = await startTestServer(cfg);

    const reg = await request(app)
      .post('/api/register')
      .send({ username: 'MeFarmer', password: 'password123' })
      .expect(201);
    const { token, userId } = reg.body as AuthResponse;

    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(url, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });
    openSockets.push(socket);

    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', (err) => reject(err));
    });

    const meResponse = await new Promise<
      Parameters<Ack<{ userId: string; name: string; homeFarmId: string; economy: EconomyState }>>[0]
    >((resolve) => {
      socket.emit('me:get', (res) => resolve(res));
    });

    expect(meResponse.ok).toBe(true);
    if (meResponse.ok) {
      expect(meResponse.data.userId).toBe(userId);
      expect(meResponse.data.name).toBe('MeFarmer');
      expect(typeof meResponse.data.homeFarmId).toBe('string');
      expect(meResponse.data.economy.coins).toBe(100);
      expect(meResponse.data.economy.inventory.seed_carrot).toBe(5);
    }
  });
});