import { describe, expect, it, vi } from 'vitest';
import { FARM_SPAWN, MOVE_TICK_HZ } from '@shared/constants';
import { getPlotCenter } from '@shared/farm-layout';
import type { ActionError, Vec2 } from '@shared/protocol';
import { MockConnection, type MockIntervalScheduler } from '../src/net/MockConnection';

function createFakeScheduler() {
  let nextId = 1;
  const callbacks = new Map<number, { fn: () => void; ms: number }>();

  const scheduler: MockIntervalScheduler = {
    setInterval(fn, ms) {
      const id = nextId++;
      callbacks.set(id, { fn, ms });
      return id as unknown as ReturnType<typeof setInterval>;
    },
    clearInterval(handle) {
      callbacks.delete(handle as unknown as number);
    },
  };

  return {
    scheduler,
    tickAll() {
      for (const entry of Array.from(callbacks.values())) {
        entry.fn();
      }
    },
    activeCount() {
      return callbacks.size;
    },
  };
}

describe('MockConnection movement & range validation', () => {
  it('zwraca FARM_SPAWN w getMe/joinRoom i blokuje akcje poza zasięgiem błędem TOO_FAR', async () => {
    let now = 10_000;
    const fake = createFakeScheduler();
    const conn = new MockConnection({
      now: () => now,
      scheduler: fake.scheduler,
      autoStartTick: false,
    });

    const me = await conn.getMe();
    const room = await conn.joinRoom(me.homeFarmId);
    expect(room.you.pos).toEqual(FARM_SPAWN);

    const plotId = room.farm!.plots[0].id;
    try {
      await conn.plant(plotId, 'carrot');
      expect.fail('Oczekiwano TOO_FAR');
    } catch (err) {
      expect((err as ActionError).code).toBe('TOO_FAR');
    }
  });

  it('przesuwa postać przez moveTo, emituje room:snapshot tylko przy zmianie pozycji i czyści interwał przy disconnect', async () => {
    let now = 10_000;
    const fake = createFakeScheduler();
    const conn = new MockConnection({
      now: () => now,
      scheduler: fake.scheduler,
    });

    const snapshots: Array<{ t: number; players: { id: string; pos: Vec2 }[] }> = [];
    const unsub = conn.on('room:snapshot', (snap) => snapshots.push(snap));

    const me = await conn.getMe();
    const room = await conn.joinRoom(me.homeFarmId);
    const plotCenter = getPlotCenter(0);

    conn.moveTo(plotCenter, 70);

    const intervalMs = 1000 / MOVE_TICK_HZ;
    for (let i = 0; i < 40; i++) {
      now += intervalMs;
      fake.tickAll();
    }

    expect(snapshots.length).toBeGreaterThan(0);
    const countAfterMove = snapshots.length;

    // Brak ruchu -> brak nowej migawki
    now += intervalMs;
    fake.tickAll();
    expect(snapshots.length).toBe(countAfterMove);

    // Po dojściu w zasięg sadzenie powinno zadziałać
    const planted = await conn.plant(room.farm!.plots[0].id, 'carrot');
    expect(planted.plot.cropId).toBe('carrot');

    expect(fake.activeCount()).toBe(1);
    conn.disconnect();
    expect(fake.activeCount()).toBe(0);

    unsub();
    expect(vi.isFakeTimers()).toBe(false);
  });
});