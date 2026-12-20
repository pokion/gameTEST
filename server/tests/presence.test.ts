import { describe, expect, it } from 'vitest';
import { FARM_SPAWN } from '@shared/constants';
import { PresenceRegistry } from '../src/net/presence.js';

describe('PresenceRegistry', () => {
  it('ustawia pozycję startową na FARM_SPAWN i zwraca graczy bez duplikatów (ostatnie połączenie wygrywa)', () => {
    const presence = new PresenceRegistry();
    const roomId = 'farm:f1' as const;

    presence.joinRoom('s1', 'u1', 'Ala', roomId);
    presence.setMoveTarget('s1', { x: 200, y: 200 }, 0);
    presence.setMoveState('s1', {
      pos: { x: 210, y: 190 },
      dir: { x: 0, y: 0 },
      target: null,
      stopDistance: 0,
    });

    presence.joinRoom('s2', 'u2', 'Ola', roomId);
    presence.setMoveState('s2', {
      pos: { x: 300, y: 150 },
      dir: { x: 0, y: 0 },
      target: null,
      stopDistance: 0,
    });

    // Drugie połączenie u2 w tym samym pokoju
    presence.joinRoom('s3', 'u2', 'Ola', roomId);
    presence.setMoveState('s3', {
      pos: { x: 350, y: 160 },
      dir: { x: 0, y: 0 },
      target: null,
      stopDistance: 0,
    });

    expect(presence.getPosition('s1')).toEqual({ x: 210, y: 190 });
    expect(presence.getActiveRooms()).toEqual([roomId]);

    const players = presence.getPlayersInRoom(roomId);
    expect(players).toHaveLength(2);
    expect(players.find((p) => p.id === 'u1')?.pos).toEqual({ x: 210, y: 190 });
    expect(players.find((p) => p.id === 'u2')?.pos).toEqual({ x: 350, y: 160 });

    const joinNew = presence.joinRoom('s4', 'u3', 'Jan', roomId);
    expect(joinNew.entry.move.pos).toEqual(FARM_SPAWN);
  });

  it('czyści cel przy setMoveDir i kierunek przy setMoveTarget oraz informuje o opuszczeniu pokoju', () => {
    const presence = new PresenceRegistry();
    const roomId = 'farm:f1' as const;

    presence.joinRoom('s1', 'u1', 'Ala', roomId);
    presence.setMoveTarget('s1', { x: 500, y: 200 }, 50);
    expect(presence.getEntry('s1')?.move.target).toEqual({ x: 500, y: 200 });

    presence.setMoveDir('s1', { x: 1, y: 0 });
    expect(presence.getEntry('s1')?.move.target).toBeNull();
    expect(presence.getEntry('s1')?.move.dir).toEqual({ x: 1, y: 0 });

    const left = presence.leaveSocket('s1');
    expect(left.leftUser).toBe(true);
    expect(presence.getActiveRooms()).toEqual([]);
  });
});