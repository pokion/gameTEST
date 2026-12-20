import { describe, expect, it } from 'vitest';
import type { ItemDef } from '@shared/data-types';
import itemsData from '@shared/data/items.json';
import { buildShopRows, getMaxAffordableQty } from '../src/ui/shopLogic';

const ITEMS = itemsData as ItemDef[];

describe('shopLogic', () => {
  it('wylicza maksymalną liczbę sztuk, na które stać gracza', () => {
    expect(getMaxAffordableQty(100, 10)).toBe(10);
    expect(getMaxAffordableQty(24, 10)).toBe(2);
    expect(getMaxAffordableQty(0, 10)).toBe(0);
    expect(getMaxAffordableQty(100, null)).toBe(0);
    expect(getMaxAffordableQty(100, 0)).toBe(0);
  });

  it('buduje wiersze sklepu i blokuje przyciski przy braku monet lub przedmiotów', () => {
    const rows = buildShopRows(ITEMS, {
      coins: 12,
      inventory: { seed_carrot: 1, carrot: 6 },
    });

    const seedCarrot = rows.find((r) => r.itemId === 'seed_carrot');
    const carrot = rows.find((r) => r.itemId === 'carrot');
    const seedPotato = rows.find((r) => r.itemId === 'seed_potato');

    expect(seedCarrot).toMatchObject({
      name: 'Nasiona marchwi',
      ownedQty: 1,
      buyPrice: 10,
      sellPrice: null,
      canBuy1: true,
      canBuy5: false,
      canSell1: false,
      canSellAll: false,
      maxAffordableQty: 1,
    });

    expect(carrot).toMatchObject({
      name: 'Marchew',
      ownedQty: 6,
      buyPrice: null,
      sellPrice: 8,
      canBuy1: false,
      canBuy5: false,
      canSell1: true,
      canSell5: true,
      canSellAll: true,
    });

    expect(seedPotato).toMatchObject({
      ownedQty: 0,
      canBuy1: false,
      canBuy5: false,
      maxAffordableQty: 0,
    });
  });
});