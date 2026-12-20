import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CropDef, ItemDef } from '@shared/data-types';

export interface GameData {
  items: Map<string, ItemDef>;
  crops: Map<string, CropDef>;
  getItem: (id: string) => ItemDef | undefined;
  getCrop: (id: string) => CropDef | undefined;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_ITEMS_PATH = path.resolve(__dirname, '../../../shared/data/items.json');
const DEFAULT_CROPS_PATH = path.resolve(__dirname, '../../../shared/data/crops.json');

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isNonNegativeOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0);
}

function validateItems(raw: unknown): Map<string, ItemDef> {
  if (!Array.isArray(raw)) {
    throw new Error('items.json musi zawierać tablicę przedmiotów.');
  }

  const items = new Map<string, ItemDef>();

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      throw new Error('Nieprawidłowy wpis przedmiotu w items.json.');
    }

    const item = entry as Partial<ItemDef>;
    if (typeof item.id !== 'string' || item.id.trim() === '') {
      throw new Error('Przedmiot w items.json musi posiadać niepusty identyfikator id.');
    }
    if (items.has(item.id)) {
      throw new Error(`Zduplikowany identyfikator przedmiotu w items.json: "${item.id}".`);
    }
    if (typeof item.name !== 'string' || item.name.trim() === '') {
      throw new Error(`Przedmiot "${item.id}" musi posiadać niepustą nazwę name.`);
    }
    if (!isNonNegativeOrNull(item.buyPrice)) {
      throw new Error(`Nieprawidłowa cena buyPrice dla przedmiotu "${item.id}".`);
    }
    if (!isNonNegativeOrNull(item.sellPrice)) {
      throw new Error(`Nieprawidłowa cena sellPrice dla przedmiotu "${item.id}".`);
    }

    items.set(item.id, {
      id: item.id,
      name: item.name,
      buyPrice: item.buyPrice,
      sellPrice: item.sellPrice,
    });
  }

  return items;
}

function validateCrops(raw: unknown, items: Map<string, ItemDef>): Map<string, CropDef> {
  if (!Array.isArray(raw)) {
    throw new Error('crops.json musi zawierać tablicę roślin.');
  }

  const crops = new Map<string, CropDef>();

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      throw new Error('Nieprawidłowy wpis rośliny w crops.json.');
    }

    const crop = entry as Partial<CropDef>;
    if (typeof crop.id !== 'string' || crop.id.trim() === '') {
      throw new Error('Roślina w crops.json musi posiadać niepusty identyfikator id.');
    }
    if (crops.has(crop.id)) {
      throw new Error(`Zduplikowany identyfikator rośliny w crops.json: "${crop.id}".`);
    }
    if (typeof crop.name !== 'string' || crop.name.trim() === '') {
      throw new Error(`Roślina "${crop.id}" musi posiadać niepustą nazwę name.`);
    }
    if (typeof crop.seedItemId !== 'string' || !items.has(crop.seedItemId)) {
      throw new Error(
        `Roślina "${crop.id}" wskazuje na nieistniejące nasiono seedItemId: "${String(crop.seedItemId)}".`
      );
    }
    if (typeof crop.yieldItemId !== 'string' || !items.has(crop.yieldItemId)) {
      throw new Error(
        `Roślina "${crop.id}" wskazuje na nieistniejący plon yieldItemId: "${String(crop.yieldItemId)}".`
      );
    }
    if (!Number.isInteger(crop.yieldQty) || !isPositiveFiniteNumber(crop.yieldQty)) {
      throw new Error(`Roślina "${crop.id}" musi mieć dodatnią całkowitą ilość plonu yieldQty.`);
    }
    if (!Number.isInteger(crop.stages) || !isPositiveFiniteNumber(crop.stages)) {
      throw new Error(`Roślina "${crop.id}" musi mieć dodatnią całkowitą liczbę etapów stages.`);
    }
    if (!Array.isArray(crop.stageDurationsMs) || crop.stageDurationsMs.length !== crop.stages) {
      throw new Error(
        `Roślina "${crop.id}" ma niezgodną długość stageDurationsMs (oczekiwano ${crop.stages}).`
      );
    }

    for (let i = 0; i < crop.stageDurationsMs.length; i += 1) {
      const duration = crop.stageDurationsMs[i];
      if (!isPositiveFiniteNumber(duration)) {
        throw new Error(
          `Roślina "${crop.id}" ma nieprawidłowy czas etapu ${i}: ${String(duration)}.`
        );
      }
    }

    crops.set(crop.id, {
      id: crop.id,
      name: crop.name,
      seedItemId: crop.seedItemId,
      yieldItemId: crop.yieldItemId,
      yieldQty: crop.yieldQty,
      stages: crop.stages,
      stageDurationsMs: [...crop.stageDurationsMs],
    });
  }

  return crops;
}

export function createGameDataFromRaw(rawItems: unknown, rawCrops: unknown): GameData {
  const items = validateItems(rawItems);
  const crops = validateCrops(rawCrops, items);

  return {
    items,
    crops,
    getItem: (id: string) => items.get(id),
    getCrop: (id: string) => crops.get(id),
  };
}

export function loadGameData(
  itemsPath: string = DEFAULT_ITEMS_PATH,
  cropsPath: string = DEFAULT_CROPS_PATH
): GameData {
  const rawItems: unknown = JSON.parse(fs.readFileSync(itemsPath, 'utf8'));
  const rawCrops: unknown = JSON.parse(fs.readFileSync(cropsPath, 'utf8'));
  return createGameDataFromRaw(rawItems, rawCrops);
}

export const gameData: GameData = loadGameData();

export function getCrop(id: string): CropDef | undefined {
  return gameData.getCrop(id);
}

export function getItem(id: string): ItemDef | undefined {
  return gameData.getItem(id);
}