import crypto from 'node:crypto';
import { io, type Socket } from 'socket.io-client';
import { FARM_SPAWN } from '@shared/constants';
import { getPlotCenter } from '@shared/farm-layout';
import type {
  AuthResponse,
  ClientToServerEvents,
  ServerToClientEvents,
} from '@shared/protocol';

const url = process.env.SERVER_URL ?? 'http://localhost:3000';
const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS ?? '10000');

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
      reject(new Error(`Przekroczono czas oczekiwania (${timeoutMs} ms)`));
    }, timeoutMs);

    socket.on('connect', () => {
      socket.emit('me:get', (meRes) => {
        if (!meRes.ok) {
          clearTimeout(timer);
          socket.disconnect();
          reject(new Error(`[SMOKE] me:get błąd: ${meRes.error.code}`));
          return;
        }

        const farmId = meRes.data.homeFarmId;
        socket.emit('room:join', { roomId: `farm:${farmId}` }, (joinRes) => {
          if (!joinRes.ok) {
            clearTimeout(timer);
            socket.disconnect();
            reject(new Error(`[SMOKE] room:join błąd: ${joinRes.error.code}`));
            return;
          }

          console.log('[SMOKE] Pozycja po wejściu do farmy:', joinRes.data.you.pos);
          const plotId = `${farmId}:0`;

          // 1. Próba posadzenia ze spawnu -> oczekiwane TOO_FAR
          socket.emit('farm:plant', { plotId, cropId: 'carrot' }, (tooFarRes) => {
            if (tooFarRes.ok || tooFarRes.error.code !== 'TOO_FAR') {
              clearTimeout(timer);
              socket.disconnect();
              reject(
                new Error(
                  `[SMOKE] Oczekiwano TOO_FAR ze spawnu, otrzymano: ${JSON.stringify(tooFarRes)}`
                )
              );
              return;
            }
            console.log('[SMOKE] Sadzenie ze spawnu poprawnie odrzucone (TOO_FAR).');

            // 2. Ruch do pola 0 przez player:moveTo i czekanie na dojście po migawkach
            const plot0Center = getPlotCenter(0);
            const targetDist = Math.hypot(
              plot0Center.x - FARM_SPAWN.x,
              plot0Center.y - FARM_SPAWN.y
            );

            const onSnapshot = (snap: { t: number; players: { id: string; pos: { x: number; y: number } }[] }) => {
              const me = snap.players.find((p) => p.id === auth.userId);
              if (!me) return;
              const distToPlot = Math.hypot(me.pos.x - plot0Center.x, me.pos.y - plot0Center.y);
              if (distToPlot <= 120) {
                socket.off('room:snapshot', onSnapshot);
                console.log('[SMOKE] Gracz dotarł w zasięg pola:', me.pos, 'dystans:', distToPlot.toFixed(1));

                socket.emit('farm:plant', { plotId, cropId: 'carrot' }, (plantRes) => {
                  if (!plantRes.ok) {
                    clearTimeout(timer);
                    socket.disconnect();
                    reject(new Error(`[SMOKE] farm:plant błąd: ${plantRes.error.code}`));
                    return;
                  }

                  socket.emit('farm:water', { plotId }, (waterRes) => {
                    clearTimeout(timer);
                    if (!waterRes.ok) {
                      socket.disconnect();
                      reject(new Error(`[SMOKE] farm:water błąd: ${waterRes.error.code}`));
                      return;
                    }

                    console.log(
                      '[SMOKE] Stan po sadzeniu i podlaniu:',
                      JSON.stringify({
                        plot: waterRes.data.plot,
                        economy: plantRes.data.economy,
                      })
                    );
                    socket.disconnect();
                    resolve();
                  });
                });
              }
            };

            socket.on('room:snapshot', onSnapshot);
            socket.emit('player:moveTo', {
              target: plot0Center,
              stopDistance: Math.max(0, Math.min(300, targetDist - 40)),
            });
          });
        });
      });
    });

    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(new Error(`[SMOKE] Błąd połączenia z tokenem: ${err.message}`));
    });
  });

  console.log('[SMOKE] Test dymny B5 zakończony sukcesem.');
}

runSmoke().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});