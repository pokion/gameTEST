import './ui.css';

export type ToastKind = 'error' | 'info';

export interface ToastController {
  show(message: string, kind?: ToastKind, durationMs?: number): void;
  destroy(): void;
}

export function createToastController(uiRoot: HTMLElement): ToastController {
  const container = document.createElement('div');
  container.className = 'fwm-toast-container';
  uiRoot.appendChild(container);

  const show = (
    message: string,
    kind: ToastKind = 'error',
    durationMs = 3000
  ): void => {
    const toast = document.createElement('div');
    toast.className =
      kind === 'info' ? 'fwm-toast fwm-toast--info' : 'fwm-toast';
    toast.textContent = message;
    container.appendChild(toast);

    window.setTimeout(() => {
      toast.classList.add('fwm-toast--hidden');
      window.setTimeout(() => {
        toast.remove();
      }, 260);
    }, durationMs);
  };

  const destroy = (): void => {
    container.remove();
  };

  return { show, destroy };
}