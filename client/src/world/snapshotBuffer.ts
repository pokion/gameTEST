import type { Vec2 } from '@shared/protocol';

export interface SnapshotEntry {
  serverTime: number;
  pos: Vec2;
}

const MAX_SNAPSHOT_AGE_MS = 1000;

export class SnapshotBuffer {
  private entries: SnapshotEntry[] = [];

  push(serverTime: number, pos: Vec2): void {
    const copy: Vec2 = { x: pos.x, y: pos.y };

    const existingIdx = this.entries.findIndex((e) => e.serverTime === serverTime);
    if (existingIdx !== -1) {
      this.entries[existingIdx] = { serverTime, pos: copy };
    } else {
      this.entries.push({ serverTime, pos: copy });
      this.entries.sort((a, b) => a.serverTime - b.serverTime);
    }

    this.prune(serverTime);
  }

  sample(renderServerTime: number): Vec2 | null {
    if (this.entries.length === 0) return null;

    this.prune(renderServerTime);

    if (this.entries.length === 1) {
      return { ...this.entries[0].pos };
    }

    const first = this.entries[0];
    if (renderServerTime <= first.serverTime) {
      return { ...first.pos };
    }

    const last = this.entries[this.entries.length - 1];
    if (renderServerTime >= last.serverTime) {
      return { ...last.pos };
    }

    for (let i = 0; i < this.entries.length - 1; i++) {
      const a = this.entries[i];
      const b = this.entries[i + 1];
      if (renderServerTime >= a.serverTime && renderServerTime <= b.serverTime) {
        const span = b.serverTime - a.serverTime;
        const t = span > 0 ? (renderServerTime - a.serverTime) / span : 0;
        return {
          x: a.pos.x + (b.pos.x - a.pos.x) * t,
          y: a.pos.y + (b.pos.y - a.pos.y) * t,
        };
      }
    }

    return { ...last.pos };
  }

  clear(): void {
    this.entries = [];
  }

  private prune(referenceTime: number): void {
    const cutoff = referenceTime - MAX_SNAPSHOT_AGE_MS;
    while (this.entries.length > 1 && this.entries[0].serverTime < cutoff) {
      this.entries.shift();
    }
  }
}