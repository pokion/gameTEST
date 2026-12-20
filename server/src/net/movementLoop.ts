import { MOVE_TICK_HZ } from '@shared/constants';
import { stepMove } from '@shared/movement';
import type { RoomId, Vec2 } from '@shared/protocol';
import type { PresenceRegistry } from './presence.js';
import type { GameSocketServer } from './socketServer.js';

export interface MovementLoopOptions {
  presence: PresenceRegistry;
  io: GameSocketServer;
  now?: () => number;
}

export interface MovementLoop {
  start: () => void;
  stop: () => void;
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function roundVec2(pos: Vec2): Vec2 {
  return {
    x: roundToTenth(pos.x),
    y: roundToTenth(pos.y),
  };
}

export function createMovementLoop(options: MovementLoopOptions): MovementLoop {
  const { presence, io } = options;
  const nowFn = options.now ?? (() => Date.now());
  const intervalMs = 1000 / MOVE_TICK_HZ;

  let timer: ReturnType<typeof setInterval> | null = null;
  let lastTickMs: number | null = null;

  function tick(): void {
    const currentMs = nowFn();
    const dtMs = lastTickMs === null ? intervalMs : Math.max(0, currentMs - lastTickMs);
    lastTickMs = currentMs;

    const entries = presence.getEntries();
    if (entries.length === 0) return;

    const changedRooms = new Set<RoomId>();

    for (const entry of entries) {
      const before = entry.move.pos;
      const nextMove = stepMove(entry.move, dtMs);
      presence.setMoveState(entry.socketId, nextMove);

      const beforeRounded = roundVec2(before);
      const afterRounded = roundVec2(nextMove.pos);
      if (beforeRounded.x !== afterRounded.x || beforeRounded.y !== afterRounded.y) {
        changedRooms.add(entry.roomId);
      }
    }

    for (const roomId of changedRooms) {
      const players = presence.getPlayersInRoom(roomId).map((player) => ({
        id: player.id,
        pos: roundVec2(player.pos),
      }));

      io.to(roomId).emit('room:snapshot', {
        t: currentMs,
        players,
      });
    }
  }

  function start(): void {
    if (timer !== null) return;
    lastTickMs = nowFn();
    timer = setInterval(tick, intervalMs);
    timer.unref();
  }

  function stop(): void {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
    lastTickMs = null;
  }

  return { start, stop };
}