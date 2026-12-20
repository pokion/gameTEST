import './ui.css';
import type { ItemDef } from '@shared/data-types';
import type { EconomyState } from '@shared/protocol';
import itemsData from '@shared/data/items.json';

const ITEMS_BY_ID = new Map<string, ItemDef>(
  (itemsData as ItemDef[]).map((item) => [item.id, item])
);

export interface HudOptions {
  showLogout?: boolean;
  onLogout?: () => void;
}

export interface HudController {
  update(economy: EconomyState): void;
  destroy(): void;
}

export function createHud(
  uiRoot: HTMLElement,
  options: HudOptions = {}
): HudController {
  const root = document.createElement('aside');
  root.className = 'fwm-hud';

  const coinsRow = document.createElement('div');
  coinsRow.className = 'fwm-hud__coins';

  const coinsLabel = document.createElement('span');
  coinsLabel.textContent = 'Monety';

  const coinsValue = document.createElement('span');
  coinsValue.textContent = '0';

  coinsRow.append(coinsLabel, coinsValue);

  const title = document.createElement('div');
  title.className = 'fwm-hud__title';
  title.textContent = 'Ekwipunek';

  const list = document.createElement('ul');
  list.className = 'fwm-hud__list';

  root.append(coinsRow, title, list);

  if (options.showLogout && options.onLogout) {
    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.className = 'fwm-btn fwm-hud__logout';
    logoutBtn.textContent = 'Wyloguj';
    logoutBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      options.onLogout?.();
    });
    root.appendChild(logoutBtn);
  }

  uiRoot.appendChild(root);

  const update = (economy: EconomyState): void => {
    coinsValue.textContent = String(economy.coins);
    list.replaceChildren();

    const entries = Object.entries(economy.inventory).filter(
      ([, qty]) => qty > 0
    );

    if (entries.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'fwm-hud__empty';
      empty.textContent = 'Pusty ekwipunek';
      list.appendChild(empty);
      return;
    }

    for (const [itemId, qty] of entries) {
      const item = ITEMS_BY_ID.get(itemId);
      const li = document.createElement('li');
      li.className = 'fwm-hud__item';

      const nameSpan = document.createElement('span');
      nameSpan.textContent = item ? item.name : itemId;

      const qtySpan = document.createElement('strong');
      qtySpan.textContent = `x${qty}`;

      li.append(nameSpan, qtySpan);
      list.appendChild(li);
    }
  };

  const destroy = (): void => {
    root.remove();
  };

  return { update, destroy };
}