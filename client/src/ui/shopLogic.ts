import type { ItemDef } from '@shared/data-types';
import type { EconomyState } from '@shared/protocol';

export interface ShopRow {
  itemId: string;
  name: string;
  ownedQty: number;
  buyPrice: number | null;
  sellPrice: number | null;
  canBuy1: boolean;
  canBuy5: boolean;
  canSell1: boolean;
  canSell5: boolean;
  canSellAll: boolean;
  maxAffordableQty: number;
}

export const SHOP_PACK_SIZE = 5;

export function getMaxAffordableQty(
  coins: number,
  buyPrice: number | null
): number {
  if (buyPrice === null || buyPrice <= 0 || coins <= 0) {
    return 0;
  }
  return Math.floor(coins / buyPrice);
}

export function buildShopRows(
  items: readonly ItemDef[],
  economy: EconomyState
): ShopRow[] {
  const rows: ShopRow[] = [];

  for (const item of items) {
    const hasBuy = item.buyPrice !== null && item.buyPrice > 0;
    const hasSell = item.sellPrice !== null && item.sellPrice > 0;
    if (!hasBuy && !hasSell) {
      continue;
    }

    const ownedQty = Math.max(0, economy.inventory[item.id] ?? 0);
    const maxAffordableQty = getMaxAffordableQty(economy.coins, item.buyPrice);

    rows.push({
      itemId: item.id,
      name: item.name,
      ownedQty,
      buyPrice: item.buyPrice,
      sellPrice: item.sellPrice,
      canBuy1: hasBuy && maxAffordableQty >= 1,
      canBuy5: hasBuy && maxAffordableQty >= SHOP_PACK_SIZE,
      canSell1: hasSell && ownedQty >= 1,
      canSell5: hasSell && ownedQty >= SHOP_PACK_SIZE,
      canSellAll: hasSell && ownedQty > 0,
      maxAffordableQty,
    });
  }

  return rows;
}