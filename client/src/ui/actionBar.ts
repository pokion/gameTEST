import './ui.css';
import type { CropDef, ItemDef } from '@shared/data-types';
import type { Inventory } from '@shared/protocol';
import cropsData from '@shared/data/crops.json';
import itemsData from '@shared/data/items.json';
import type { ToolSelection } from './toolLogic';

const CROPS = cropsData as CropDef[];
const ITEMS_BY_ID = new Map<string, ItemDef>(
  (itemsData as ItemDef[]).map((item) => [item.id, item])
);

export interface ActionBarSlot {
  keyNumber: number;
  tool: Exclude<ToolSelection, null>;
  label: string;
  count?: number;
}

export interface ActionBarController {
  update(inventory: Inventory, selectedTool: ToolSelection): void;
  getSlots(): ActionBarSlot[];
  destroy(): void;
}

export function createActionBar(
  uiRoot: HTMLElement,
  onSelectTool: (tool: ToolSelection) => void
): ActionBarController {
  const bar = document.createElement('div');
  bar.className = 'fwm-action-bar';
  uiRoot.appendChild(bar);

  let currentSlots: ActionBarSlot[] = [];

  const buildSlots = (inventory: Inventory): ActionBarSlot[] => {
    const slots: ActionBarSlot[] = [
      { keyNumber: 1, tool: { kind: 'water' }, label: 'Konewka' },
      { keyNumber: 2, tool: { kind: 'harvest' }, label: 'Zbiór' },
    ];

    let nextKey = 3;
    for (const crop of CROPS) {
      if (nextKey > 9) break;
      const qty = inventory[crop.seedItemId] ?? 0;
      if (qty <= 0) continue;

      const seedItem = ITEMS_BY_ID.get(crop.seedItemId);
      slots.push({
        keyNumber: nextKey,
        tool: { kind: 'seed', cropId: crop.id },
        label: seedItem?.name ?? crop.name,
        count: qty,
      });
      nextKey += 1;
    }

    return slots;
  };

  const isSameTool = (a: ToolSelection, b: ToolSelection): boolean => {
    if (a === null || b === null) return a === b;
    if (a.kind !== b.kind) return false;
    if (a.kind === 'seed' && b.kind === 'seed') {
      return a.cropId === b.cropId;
    }
    return true;
  };

  const update = (inventory: Inventory, selectedTool: ToolSelection): void => {
    currentSlots = buildSlots(inventory);
    bar.replaceChildren();

    for (const slot of currentSlots) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fwm-action-slot';
      if (isSameTool(slot.tool, selectedTool)) {
        btn.classList.add('fwm-action-slot--active');
      }

      const keyBadge = document.createElement('span');
      keyBadge.className = 'fwm-action-slot__key';
      keyBadge.textContent = String(slot.keyNumber);

      const nameEl = document.createElement('span');
      nameEl.className = 'fwm-action-slot__label';
      nameEl.textContent = slot.label;

      btn.append(keyBadge, nameEl);

      if (slot.count !== undefined) {
        const countEl = document.createElement('span');
        countEl.className = 'fwm-action-slot__count';
        countEl.textContent = `x${slot.count}`;
        btn.appendChild(countEl);
      }

      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const nextTool = isSameTool(slot.tool, selectedTool) ? null : slot.tool;
        onSelectTool(nextTool);
      });

      bar.appendChild(btn);
    }
  };

  const getSlots = (): ActionBarSlot[] => currentSlots.slice();

  const destroy = (): void => {
    bar.remove();
  };

  return { update, getSlots, destroy };
}