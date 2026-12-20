import crypto from 'node:crypto';
import { io, type Socket } from 'socket.io-client';
import type {
  AuthResponse,
  ClientToServerEvents,
  ServerToClientEvents,
} from '@shared/protocol';

const url = process.env.SERVER_URL ?? 'http://localhost:3000';
const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS ?? '5000');

async function checkUnauthenticatedRejected(): Promise<void> {
  const socket = io(url, {
    auth: {},
    transports: ['websocket', 'polling'],
    reconnection: false,
    timeout: timeoutMs,
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error('Oczekiwano odrzucenia połączenia bez tokena (NOT_AUTHENTICATED)'));
    }, timeoutMs);

    socket.on('connect', () => {
      clearTimeout(timer);
      socket.disconnect();
      reject(new Error('Błąd: połączenie bez tokena zostało zaakceptowane'));
    });

    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      if (err.message === 'NOT_AUTHENTICATED') {
        console.log('[SMOKE] Połączenie bez tokena poprawnie odrzucone (NOT_AUTHENTICATED).');
        resolve();
      } else {
        reject(new Error(`[SMOKE] Nieoczekiwany błąd połączenia: ${err.message}`));
      }
    });
  });
}

async function registerRandomUser(): Promise<AuthResponse> {
  const suffix = crypto.randomBytes(4).toString('hex');
  const username = `smoke_${suffix}`;
  const password = 'SmokePassword123!';

  const res = await fetch(`${url}/api/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`[SMOKE] Rejestracja nie powiodła się (${res.status}): ${text}`);
  }

  return (await res.json()) as AuthResponse;
}

async function runSmoke(): Promise<void> {
  await checkUnauthenticatedRejected();

  const auth = await registerRandomUser();
  console.log('[SMOKE] Zarejestrowano użytkownika:', {
    userId: auth.userId,
    username: auth.username,
  });

  const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(url, {
    auth: { token: auth.token },
    transports: ['websocket', 'polling'],
    reconnection: false,
    timeout: timeoutMs,
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error(`Przekroczono czas oczekiwania na połączenie (${timeoutMs} ms)`));
    }, timeoutMs);

    socket.on('connect', () => {
      clearTimeout(timer);
      console.log(`[SMOKE] Połączono z tokenem, socketId=${socket.id}`);

      socket.emit('me:get', (res) => {
        if (!res.ok) {
          socket.disconnect();
          reject(new Error(`[SMOKE] me:get zwróciło błąd: ${res.error.code}`));
          return;
        }

        console.log('[SMOKE] me:get OK:', JSON.stringify(res.data));
        socket.disconnect();
        resolve();
      });
    });

    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(new Error(`[SMOKE] Błąd połączenia z tokenem: ${err.message}`));
    });
  });

  console.log('[SMOKE] Test dymny B2 zakończony sukcesem.');
}

runSmoke().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});