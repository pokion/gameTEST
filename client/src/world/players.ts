import Phaser from 'phaser';
import type { PlayerState, Vec2 } from '@shared/protocol';
import { SnapshotBuffer } from './snapshotBuffer';

interface PlayerVisual {
  id: string;
  name: string;
  isLocal: boolean;
  buffer: SnapshotBuffer;
  currentPos: Vec2;
  circle: Phaser.GameObjects.Arc;
  label: Phaser.GameObjects.Text;
}

const PLAYER_RADIUS = 14;
const LOCAL_COLOR = 0x2196f3;
const REMOTE_COLOR = 0xff9800;

export class PlayersLayer {
  private readonly scene: Phaser.Scene;
  private readonly localPlayerId: string;
  private readonly players = new Map<string, PlayerVisual>();

  constructor(scene: Phaser.Scene, localPlayerId: string) {
    this.scene = scene;
    this.localPlayerId = localPlayerId;
  }

  seed(players: PlayerState[], serverTime: number): void {
    this.clear();
    for (const player of players) {
      this.upsert(player, serverTime);
    }
  }

  upsert(player: PlayerState, serverTime: number): void {
    const isLocal = player.id === this.localPlayerId;
    let visual = this.players.get(player.id);

    if (!visual) {
      const fillColor = isLocal ? LOCAL_COLOR : REMOTE_COLOR;
      const circle = this.scene.add
        .circle(player.pos.x, player.pos.y, PLAYER_RADIUS, fillColor, 0.95)
        .setStrokeStyle(2, 0xffffff);

      const label = this.scene.add
        .text(player.pos.x, player.pos.y - PLAYER_RADIUS - 10, player.name, {
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#ffffff',
          backgroundColor: 'rgba(0, 0, 0, 0.55)',
          padding: { x: 4, y: 1 },
        })
        .setOrigin(0.5);

      const buffer = new SnapshotBuffer();
      buffer.push(serverTime, player.pos);

      visual = {
        id: player.id,
        name: player.name,
        isLocal,
        buffer,
        currentPos: { x: player.pos.x, y: player.pos.y },
        circle,
        label,
      };
      this.players.set(player.id, visual);
    } else {
      visual.name = player.name;
      visual.label.setText(player.name);
      visual.buffer.push(serverTime, player.pos);
    }
  }

  remove(playerId: string): void {
    const visual = this.players.get(playerId);
    if (!visual) return;
    visual.circle.destroy();
    visual.label.destroy();
    this.players.delete(playerId);
  }

  applySnapshot(
    serverTime: number,
    snapshots: { id: string; pos: Vec2 }[]
  ): void {
    for (const snap of snapshots) {
      const visual = this.players.get(snap.id);
      if (visual) {
        visual.buffer.push(serverTime, snap.pos);
      }
    }
  }

  updateRender(renderServerTime: number): void {
    for (const visual of this.players.values()) {
      const sampled = visual.buffer.sample(renderServerTime);
      if (sampled) {
        visual.currentPos = sampled;
      }
      visual.circle.setPosition(visual.currentPos.x, visual.currentPos.y);
      visual.label.setPosition(
        visual.currentPos.x,
        visual.currentPos.y - PLAYER_RADIUS - 10
      );

      const baseDepth = 10 + visual.currentPos.y;
      visual.circle.setDepth(baseDepth);
      visual.label.setDepth(baseDepth + 0.1);
    }
  }

  getLocalPosition(): Vec2 | null {
    const local = this.players.get(this.localPlayerId);
    if (!local) return null;
    return { x: local.currentPos.x, y: local.currentPos.y };
  }

  clear(): void {
    for (const visual of this.players.values()) {
      visual.circle.destroy();
      visual.label.destroy();
    }
    this.players.clear();
  }
}