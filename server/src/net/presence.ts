import { FARM_SPAWN } from '@shared/constants';
import { clampToWorld, normalizeDir, type MoveState } from '@shared/movement';
import type { PlayerState, RoomId, Vec2 } from '@shared/protocol';

export interface PresenceEntry {
  socketId: string;
  userId: string;
  name: string;
  roomId: RoomId;
  move: MoveState;
}

function createInitialMoveState(pos: Vec2 = FARM_SPAWN): MoveState {
  return {
    pos: clampToWorld(pos),
    dir: { x: 0, y: 0 },
    target: null,
    stopDistance: 0,
  };
}

export class PresenceRegistry {
  private readonly bySocket = new Map<string, PresenceEntry>();

  public joinRoom(
    socketId: string,
    userId: string,
    name: string,
    roomId: RoomId,
    pos: Vec2 = FARM_SPAWN
  ): { previousRoomId: RoomId | null; leftUser: boolean; entry: PresenceEntry } {
    const previous = this.bySocket.get(socketId);
    const previousRoomId = previous ? previous.roomId : null;

    const existingSameUser = this.findEntryForUserInRoom(roomId, userId);
    const initialPos = existingSameUser ? existingSameUser.move.pos : pos;

    const entry: PresenceEntry = {
      socketId,
      userId,
      name,
      roomId,
      move: createInitialMoveState(initialPos),
    };
    this.bySocket.set(socketId, entry);

    let leftUser = false;
    if (previousRoomId && previousRoomId !== roomId) {
      leftUser = !this.hasUserInRoom(previousRoomId, userId);
    }

    return { previousRoomId, leftUser, entry };
  }

  public leaveSocket(socketId: string): { entry: PresenceEntry | null; leftUser: boolean } {
    const entry = this.bySocket.get(socketId) ?? null;
    if (!entry) {
      return { entry: null, leftUser: false };
    }

    this.bySocket.delete(socketId);
    const leftUser = !this.hasUserInRoom(entry.roomId, entry.userId);
    return { entry, leftUser };
  }

  public getRoomId(socketId: string): RoomId | null {
    return this.bySocket.get(socketId)?.roomId ?? null;
  }

  public getEntry(socketId: string): PresenceEntry | undefined {
    return this.bySocket.get(socketId);
  }

  public getPosition(socketId: string): Vec2 | null {
    const entry = this.bySocket.get(socketId);
    if (!entry) return null;
    return { x: entry.move.pos.x, y: entry.move.pos.y };
  }

  public setMoveDir(socketId: string, dir: Vec2): boolean {
    const entry = this.bySocket.get(socketId);
    if (!entry) return false;

    const normalized = normalizeDir(dir);
    entry.move = {
      pos: entry.move.pos,
      dir: normalized,
      target: null,
      stopDistance: entry.move.stopDistance,
    };
    return true;
  }

  public setMoveTarget(socketId: string, target: Vec2, stopDistance = 0): boolean {
    const entry = this.bySocket.get(socketId);
    if (!entry) return false;

    const clamped = clampToWorld(target);
    entry.move = {
      pos: entry.move.pos,
      dir: { x: 0, y: 0 },
      target: clamped,
      stopDistance,
    };
    return true;
  }

  public setMoveState(socketId: string, move: MoveState): boolean {
    const entry = this.bySocket.get(socketId);
    if (!entry) return false;
    entry.move = {
      pos: { x: move.pos.x, y: move.pos.y },
      dir: { x: move.dir.x, y: move.dir.y },
      target: move.target ? { x: move.target.x, y: move.target.y } : null,
      stopDistance: move.stopDistance,
    };
    return true;
  }

  public getEntries(): PresenceEntry[] {
    return Array.from(this.bySocket.values());
  }

  public getActiveRooms(): RoomId[] {
    const rooms = new Set<RoomId>();
    for (const entry of this.bySocket.values()) {
      rooms.add(entry.roomId);
    }
    return Array.from(rooms);
  }

  public hasUserInRoom(roomId: RoomId, userId: string): boolean {
    for (const entry of this.bySocket.values()) {
      if (entry.roomId === roomId && entry.userId === userId) {
        return true;
      }
    }
    return false;
  }

  public getPlayersInRoom(roomId: RoomId, excludeUserId?: string): PlayerState[] {
    const uniqueByUser = new Map<string, PlayerState>();

    for (const entry of this.bySocket.values()) {
      if (entry.roomId !== roomId) continue;
      if (excludeUserId && entry.userId === excludeUserId) continue;

      uniqueByUser.set(entry.userId, {
        id: entry.userId,
        name: entry.name,
        pos: { x: entry.move.pos.x, y: entry.move.pos.y },
      });
    }

    return Array.from(uniqueByUser.values());
  }

  public getOtherPlayersInRoom(roomId: RoomId, excludeUserId: string): PlayerState[] {
    return this.getPlayersInRoom(roomId, excludeUserId);
  }

  private findEntryForUserInRoom(roomId: RoomId, userId: string): PresenceEntry | undefined {
    let found: PresenceEntry | undefined;
    for (const entry of this.bySocket.values()) {
      if (entry.roomId === roomId && entry.userId === userId) {
        found = entry;
      }
    }
    return found;
  }
}