import { describe, expect, it } from 'vitest';
import { SnapshotBuffer } from '../src/world/snapshotBuffer';

describe('SnapshotBuffer', () => {
  it('zwraca jedyną migawkę lub ostatnią przy braku ekstrapolacji', () => {
    const buf = new SnapshotBuffer();
    buf.push(1000, { x: 10, y: 20 });

    expect(buf.sample(500)).toEqual({ x: 10, y: 20 });
    expect(buf.sample(1000)).toEqual({ x: 10, y: 20 });
    expect(buf.sample(5000)).toEqual({ x: 10, y: 20 });
  });

  it('interpoluje liniowo między sąsiednimi migawkami niezależnie od kolejności dodawania', () => {
    const buf = new SnapshotBuffer();
    buf.push(2000, { x: 200, y: 100 });
    buf.push(1000, { x: 0, y: 100 });

    expect(buf.sample(1500)).toEqual({ x: 100, y: 100 });
    expect(buf.sample(1250)).toEqual({ x: 50, y: 100 });
  });

  it('przycina migawki starsze niż około 1 sekunda', () => {
    const buf = new SnapshotBuffer();
    buf.push(1000, { x: 0, y: 0 });
    buf.push(2500, { x: 150, y: 0 });
    buf.push(2600, { x: 160, y: 0 });

    expect(buf.sample(2550)).toEqual({ x: 155, y: 0 });
  });
});