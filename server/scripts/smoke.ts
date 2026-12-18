import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@shared/protocol';

const url = process.env.SERVER_URL ?? 'http://localhost:3000';
const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS ?? '5000');

async function runSmoke(): Promise<void> {
  const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(url, {
    transports: ['websocket', 'polling'],
    reconnection: false,
    timeout: timeoutMs,
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error(`Przekroczono czas oczekiwania na połączenie (${timeoutMs} ms) z ${url}`));
    }, timeoutMs);

    socket.on('connect', () => {
      clearTimeout(timer);
      console.log(`[SMOKE] Połączono z ${url}, socketId=${socket.id}`);
      socket.disconnect();
      resolve();
    });

    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(new Error(`[SMOKE] Błąd połączenia z ${url}: ${err.message}`));
    });
  });

  console.log('[SMOKE] Test dymny zakończony sukcesem.');
}

runSmoke().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});