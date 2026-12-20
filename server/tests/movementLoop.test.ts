import { describe, expect, it, vi } from 'vitest';
import { MOVE_TICK_HZ } from '@shared/constants';
import { createMovementLoop } from '../src/net/movementLoop.js';
import { PresenceRegistry } from '../src/net/presence.js';
import type { GameSocketServer } from '../src/net/socketServer.js';

describe('movementLoop', () => {
  it('wysyła room:snapshot tylko przy zmianie pozycji, zatrzymuje się po dojściu i kończy timer po stop()', () => {
    vi.useFakeTimers();
    try {
      let nowMs = 10_000;
      const emitted: Array<{ room: string; event: string; payload: unknown }> = [];

      const ioMock = {
        to: (room: string) => ({
          emit: (event: string, payload: unknown) => {
            emitted.push({ room, event, payload });
          },
        }),
      } as unknown as GameSocketServer;

      const presence = new PresenceRegistry();
      const roomId = 'farm:f1' as const;
      presence.joinRoom('s1', 'u1', 'Ala', roomId, { x: 480, y: 450 });
      presence.setMoveTarget('s1', { x: 480, y: 410 }, 0);

      const loop = createMovementLoop({
        presence,
        io: ioMock,
        now: () => nowMs,
      });

      const stepMs = 1000 / MOVE_TICK_HZ;
      loop.start();

      // Kilka kroków w stronę celu
      for (let i = 0; i < 6; i += 1) {
        nowMs += stepMs;
        vi.advanceTimersByTime(stepMs);
      }

      const snapshots = emitted.filter((e) => e.event === 'room:snapshot');
      expect(snapshots.length).toBeGreaterThan(0);
      expect(presence.getEntry('s1')?.move.target).toBeNull();

      // Po zatrzymaniu kolejne kroki nie wysyłają nowych migawek
      const countAfterStop = emitted.filter((e) => e.event === 'room:snapshot').length;
      for (let i = 0; i < 5; i += 1) {
        nowMs += stepMs;
        vi.advanceTimersByTime(stepMs);
      }
      expect(emitted.filter((e) => e.event === 'room:snapshot').length).toBe(countAfterStop);

      loop.stop();
      const countAfterLoopStop = emitted.filter((e) => e.event === 'room:snapshot').length;
      nowMs += stepMs * 5;
      vi.advanceTimersByTime(stepMs * 5);
      expect(emitted.filter((e) => e.event === 'room:snapshot').length).toBe(countAfterLoopStop);
    } finally {
      vi.useRealTimers();
    }
  });
});