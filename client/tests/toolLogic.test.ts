import { describe, expect, it } from 'vitest';
import type { PlotStatus } from '@shared/protocol';
import { resolvePlotAction } from '../src/ui/toolLogic';

const ALL_STATUSES: PlotStatus[] = ['empty', 'needs_water', 'growing', 'ready'];

describe('resolvePlotAction', () => {
  it('zwraca podpowiedź, gdy narzędzie nie jest wybrane', () => {
    for (const status of ALL_STATUSES) {
      const res = resolvePlotAction(null, status);
      expect(res.action).toBeNull();
      expect(res.hint).toBeTruthy();
    }
  });

  it('obsługuje narzędzie nasion dla wszystkich statusów pola', () => {
    expect(resolvePlotAction({ kind: 'seed', cropId: 'carrot' }, 'empty')).toEqual({
      action: 'plant',
      cropId: 'carrot',
    });

    for (const status of ['needs_water', 'growing', 'ready'] as PlotStatus[]) {
      const res = resolvePlotAction({ kind: 'seed', cropId: 'carrot' }, status);
      expect(res.action).toBeNull();
      expect(res.hint).toContain('zajęte');
    }
  });

  it('obsługuje konewkę dla wszystkich statusów pola', () => {
    expect(resolvePlotAction({ kind: 'water' }, 'needs_water')).toEqual({
      action: 'water',
    });

    expect(resolvePlotAction({ kind: 'water' }, 'empty').action).toBeNull();
    expect(resolvePlotAction({ kind: 'water' }, 'growing').action).toBeNull();
    expect(resolvePlotAction({ kind: 'water' }, 'ready').action).toBeNull();
  });

  it('obsługuje narzędzie zbioru dla wszystkich statusów pola', () => {
    expect(resolvePlotAction({ kind: 'harvest' }, 'ready')).toEqual({
      action: 'harvest',
    });

    for (const status of ['empty', 'needs_water', 'growing'] as PlotStatus[]) {
      const res = resolvePlotAction({ kind: 'harvest' }, status);
      expect(res.action).toBeNull();
      expect(res.hint).toContain('urosło');
    }
  });
});