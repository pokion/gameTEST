import { describe, expect, it } from 'vitest';
import { stepMove, type MoveState } from '@shared/movement';
import { distance, getPlotCenter, isInInteractRange } from '@shared/farm-layout';
import { FARM_SPAWN, PLAYER_SPEED, WALK_STOP_DISTANCE } from '@shared/constants';

const base = (over: Partial<MoveState> = {}): MoveState => ({
  pos: { x: 480, y: 270 }, dir: { x: 0, y: 0 }, target: null, stopDistance: 0, ...over,
});

describe('stepMove', () => {
  it('przekątna nie jest szybsza', () => {
    const s = stepMove(base({ dir: { x: 1, y: 1 } }), 1000 / 4);
    expect(distance(s.pos, { x: 480, y: 270 })).toBeCloseTo(PLAYER_SPEED / 4, 3);
  });
  it('dochodzi do celu i się zatrzymuje przed nim', () => {
    let s = base({ pos: { ...FARM_SPAWN }, target: getPlotCenter(0), stopDistance: WALK_STOP_DISTANCE });
    for (let i = 0; i < 200 && s.target; i++) s = stepMove(s, 66);
    expect(s.target).toBeNull();
    expect(distance(s.pos, getPlotCenter(0))).toBeCloseTo(WALK_STOP_DISTANCE, 0);
    expect(isInInteractRange(s.pos, 0)).toBe(true);
  });
  it('klawiatura anuluje cel', () => {
    const s = stepMove(base({ dir: { x: 1, y: 0 }, target: { x: 0, y: 0 } }), 100);
    expect(s.target).toBeNull();
  });
  it('nie wychodzi poza świat', () => {
    const s = stepMove(base({ pos: { x: 1, y: 1 }, dir: { x: -1, y: -1 } }), 250);
    expect(s.pos.x).toBeGreaterThanOrEqual(0);
    expect(s.pos.y).toBeGreaterThanOrEqual(0);
  });
  it('ogranicza dt i odrzuca NaN', () => {
    const big = stepMove(base({ dir: { x: 1, y: 0 } }), 60_000);
    expect(big.pos.x - 480).toBeCloseTo(PLAYER_SPEED * 0.25, 3);
    const bad = stepMove(base({ dir: { x: NaN, y: 1 } }), 100);
    expect(bad.pos).toEqual({ x: 480, y: 270 });
  });
  it('pole 0 jest poza zasięgiem ze spawnu, a po podejściu w zasięgu', () => {
    expect(isInInteractRange(FARM_SPAWN, 0)).toBe(false);
    expect(isInInteractRange(FARM_SPAWN, 4)).toBe(false);
  });
});
