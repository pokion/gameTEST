import type { PlayerState, RoomId, Vec2 } from '@shared/protocol';

export interface PresenceEntry {
  socketId: string;
  userId: string;
  name: string;
  roomId: RoomId;
  pos: Vec2;
}

export class PresenceRegistry {
  private readonly bySocket = new Map<string, PresenceEntry>();

  public joinRoom(
    socketId: string,
    userId: string,
    name: string,
    roomId: RoomId,
    pos: Vec2 = { x: 0, y: 0 }
  ): { previousRoomId: RoomId | null; leftUser: boolean; entry: PresenceEntry } {
    const previous = this.bySocket.get(socketId);
    const previousRoomId = previous ? previous.roomId : null;

    const entry: PresenceEntry = {
      socketId,
      userId,
      name,
      roomId,
      pos: { x: pos.x, y: pos.y },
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

  public hasUserInRoom(roomId: RoomId, userId: string): boolean {
    for (const entry of this.bySocket.values()) {
      if (entry.roomId === roomId && entry.userId === userId) {
        return true;
      }
    }
    return false;
  }

  public getOtherPlayersInRoom(roomId: RoomId, excludeUserId: string): PlayerState[] {
    const uniqueByUser = new Map<string, PlayerState>();

    for (const entry of this.bySocket.values()) {
      if (entry.roomId !== roomId || entry.userId === excludeUserId) {
        continue;
      }
      if (!uniqueByUser.has(entry.userId)) {
        uniqueByUser.set(entry.userId, {
          id: entry.userId,
          name: entry.name,
          pos: { x: entry.pos.x, y: entry.pos.y },
        });
      }
    }

    return Array.from(uniqueByUser.values());
  }
}