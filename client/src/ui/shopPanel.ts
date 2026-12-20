import './ui.css';
import type { ItemDef } from '@shared/data-types';
import type { EconomyState } from '@shared/protocol';
import itemsData from '@shared/data/items.json';
import { buildShopRows, SHOP_PACK_SIZE, type ShopRow } from './shopLogic';

const ITEMS = itemsData as ItemDef[];

export interface ShopPanelCallbacks {
  onBuy(itemId: string, qty: number): Promise<void>;
  onSell(itemId: string, qty: number): Promise<void>;
  onClose(): void;
}

export interface ShopPanelController {
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  update(economy: EconomyState): void;
  destroy(): void;
}

export function createShopPanel(
  uiRoot: HTMLElement,
  callbacks: ShopPanelCallbacks
): ShopPanelController {
  const panel = document.createElement('section');
  panel.className = 'fwm-shop-panel';
  panel.setAttribute('aria-label', 'Sklep');
  panel.style.display = 'none';

  const header = document.createElement('div');
  header.className = 'fwm-shop-panel__header';

  const title = document.createElement('h2');
  title.className = 'fwm-shop-panel__title';
  title.textContent = 'Sklep';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'fwm-shop-panel__close';
  closeBtn.setAttribute('aria-label', 'Zamknij sklep');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    close();
    callbacks.onClose();
  });

  header.append(title, closeBtn);

  const summary = document.createElement('div');
  summary.className = 'fwm-shop-panel__summary';

  const list = document.createElement('div');
  list.className = 'fwm-shop-panel__list';

  panel.append(header, summary, list);
  uiRoot.appendChild(panel);

  let visible = false;
  let busy = false;
  let latestEconomy: EconomyState = { coins: 0, inventory: {} };

  const renderRow = (row: ShopRow): HTMLElement => {
    const itemEl = document.createElement('div');
    itemEl.className = 'fwm-shop-item';

    const info = document.createElement('div');
    info.className = 'fwm-shop-item__info';

    const nameEl = document.createElement('div');
    nameEl.className = 'fwm-shop-item__name';
    nameEl.textContent = row.name;

    const metaEl = document.createElement('div');
    metaEl.className = 'fwm-shop-item__meta';
    const priceParts: string[] = [];
    if (row.buyPrice !== null) {
      priceParts.push(`kupno: ${row.buyPrice} monet`);
    }
    if (row.sellPrice !== null) {
      priceParts.push(`skup: ${row.sellPrice} monet`);
    }
    priceParts.push(`w ekwipunku: ${row.ownedQty}`);
    metaEl.textContent = priceParts.join(' • ');

    info.append(nameEl, metaEl);

    const actions = document.createElement('div');
    actions.className = 'fwm-shop-item__actions';

    const runTransaction = async (
      fn: () => Promise<void>
    ): Promise<void> => {
      if (busy) return;
      busy = true;
      render();
      try {
        await fn();
      } finally {
        busy = false;
        render();
      }
    };

    if (row.buyPrice !== null) {
      const buy1Btn = document.createElement('button');
      buy1Btn.type = 'button';
      buy1Btn.className = 'fwm-btn fwm-btn--primary fwm-shop-btn';
      buy1Btn.textContent = 'Kup x1';
      buy1Btn.disabled = busy || !row.canBuy1;
      buy1Btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void runTransaction(() => callbacks.onBuy(row.itemId, 1));
      });
      actions.appendChild(buy1Btn);

      const buy5Btn = document.createElement('button');
      buy5Btn.type = 'button';
      buy5Btn.className = 'fwm-btn fwm-btn--primary fwm-shop-btn';
      buy5Btn.textContent = `Kup x${SHOP_PACK_SIZE}`;
      buy5Btn.disabled = busy || !row.canBuy5;
      buy5Btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void runTransaction(() => callbacks.onBuy(row.itemId, SHOP_PACK_SIZE));
      });
      actions.appendChild(buy5Btn);
    }

    if (row.sellPrice !== null) {
      const sell1Btn = document.createElement('button');
      sell1Btn.type = 'button';
      sell1Btn.className = 'fwm-btn fwm-shop-btn';
      sell1Btn.textContent = 'Sprzedaj x1';
      sell1Btn.disabled = busy || !row.canSell1;
      sell1Btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void runTransaction(() => callbacks.onSell(row.itemId, 1));
      });
      actions.appendChild(sell1Btn);

      const sell5Btn = document.createElement('button');
      sell5Btn.type = 'button';
      sell5Btn.className = 'fwm-btn fwm-shop-btn';
      sell5Btn.textContent = `Sprzedaj x${SHOP_PACK_SIZE}`;
      sell5Btn.disabled = busy || !row.canSell5;
      sell5Btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void runTransaction(() => callbacks.onSell(row.itemId, SHOP_PACK_SIZE));
      });
      actions.appendChild(sell5Btn);

      const sellAllBtn = document.createElement('button');
      sellAllBtn.type = 'button';
      sellAllBtn.className = 'fwm-btn fwm-btn--harvest fwm-shop-btn';
      sellAllBtn.textContent = 'Sprzedaj wszystko';
      sellAllBtn.disabled = busy || !row.canSellAll;
      sellAllBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void runTransaction(() => callbacks.onSell(row.itemId, row.ownedQty));
      });
      actions.appendChild(sellAllBtn);
    }

    itemEl.append(info, actions);
    return itemEl;
  };

  const render = (): void => {
    summary.textContent = `Twoje monety: ${latestEconomy.coins}`;
    const rows = buildShopRows(ITEMS, latestEconomy);
    list.replaceChildren(...rows.map(renderRow));
  };

  const open = (): void => {
    visible = true;
    panel.style.display = 'flex';
    render();
  };

  const close = (): void => {
    visible = false;
    panel.style.display = 'none';
  };

  const toggle = (): void => {
    if (visible) {
      close();
    } else {
      open();
    }
  };

  const isOpen = (): boolean => visible;

  const update = (economy: EconomyState): void => {
    latestEconomy = {
      coins: economy.coins,
      inventory: { ...economy.inventory },
    };
    if (visible) {
      render();
    }
  };

  const destroy = (): void => {
    panel.remove();
  };

  return { open, close, toggle, isOpen, update, destroy };
}