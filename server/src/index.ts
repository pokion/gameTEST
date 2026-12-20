import http from 'node:http';
import { createApp } from './app.js';
import { config } from './config.js';
import { openDatabase } from './db/database.js';
import { runMigrations } from './db/migrate.js';
import { loadGameData } from './game/data.js';
import { createFarmService } from './game/farmService.js';
import { createShopService } from './game/shopService.js';
import { logger } from './logger.js';
import { createSocketServer } from './net/socketServer.js';

function main(): void {
  const db = openDatabase(config.dbPath);
  runMigrations(db);

  const gameData = loadGameData();
  const farmService = createFarmService(db, {
    now: () => Date.now(),
    timeScale: config.timeScale,
    gameData,
  });
  const shopService = createShopService(db, {
    gameData,
    now: () => Date.now(),
  });

  const app = createApp(config, db);
  const httpServer = http.createServer(app);
  const { io, movementLoop } = createSocketServer(
    httpServer,
    config,
    db,
    farmService,
    shopService
  );

  httpServer.listen(config.port, () => {
    logger.info('Serwer uruchomiony', {
      port: config.port,
      dbPath: config.dbPath,
      clientOrigin: config.clientOrigin,
      timeScale: config.timeScale,
    });
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;

    logger.info('Otrzymano sygnał zamknięcia serwera', { signal });

    movementLoop.stop();

    io.close(() => {
      logger.info('Zamknięto serwer Socket.IO');
    });

    httpServer.close((err) => {
      if (err) {
        logger.error('Błąd podczas zamykania serwera HTTP', { error: err.message });
      } else {
        logger.info('Zamknięto serwer HTTP');
      }

      db.close();
      logger.info('Zamknięto bazę SQLite');
      process.exit(err ? 1 : 0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();