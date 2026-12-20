import { FARM_WORLD, PLAYER_SPEED } from './constants';
import type { Vec2 } from './protocol';

export interface MoveState {
  pos: Vec2;
  dir: Vec2; // sterowanie klawiaturą, długość 0..1; {0,0} = brak
  target: Vec2 | null; // cel z kliknięcia
  stopDistance: number; // zatrzymaj się tyle jednostek przed celem
}

export function clampToWorld(p: Vec2): Vec2 {
  return {
    x: Math.min(Math.max(p.x, 0), FARM_WORLD.width),
    y: Math.min(Math.max(p.y, 0), FARM_WORLD.height),
  };
}

// Zamienia niepoprawny wektor (NaN, Infinity) na zero i ogranicza długość do 1.
export function normalizeDir(dir: Vec2): Vec2 {
  if (!Number.isFinite(dir.x) || !Number.isFinite(dir.y)) return { x: 0, y: 0 };
  const len = Math.hypot(dir.x, dir.y);
  if (len <= 1) return { x: dir.x, y: dir.y };
  return { x: dir.x / len, y: dir.y / len };
}

// Jeden krok symulacji. Czysta funkcja: ta sama logika działa na serwerze i w mocku klienta.
export function stepMove(state: MoveState, dtMs: number): MoveState {
  const dt = Math.min(Math.max(dtMs, 0), 250) / 1000; // ochrona przed dużymi skokami czasu
  const dir = normalizeDir(state.dir);

  if (dir.x !== 0 || dir.y !== 0) {
    const pos = clampToWorld({
      x: state.pos.x + dir.x * PLAYER_SPEED * dt,
      y: state.pos.y + dir.y * PLAYER_SPEED * dt,
    });
    return { pos, dir, target: null, stopDistance: state.stopDistance };
  }

  if (state.target) {
    const dx = state.target.x - state.pos.x;
    const dy = state.target.y - state.pos.y;
    const dist = Math.hypot(dx, dy);
    const remaining = dist - state.stopDistance;
    if (dist === 0 || remaining <= 0.5) {
      return { ...state, dir, target: null };
    }
    const step = Math.min(PLAYER_SPEED * dt, remaining);
    const pos = clampToWorld({
      x: state.pos.x + (dx / dist) * step,
      y: state.pos.y + (dy / dist) * step,
    });
    const arrived = remaining - step <= 0.5;
    return { pos, dir, target: arrived ? null : state.target, stopDistance: state.stopDistance };
  }

  return { ...state, dir };
}
