import './ui.css';
import { validateCredentials } from './authMessages';

export type AuthMode = 'login' | 'register';

export interface LoginFormCallbacks {
  onSubmit(mode: AuthMode, username: string, password: string): Promise<void>;
}

export interface LoginFormController {
  setError(message: string | null): void;
  setBusy(busy: boolean): void;
  focusUsername(): void;
  destroy(): void;
}

export function createLoginForm(
  uiRoot: HTMLElement,
  callbacks: LoginFormCallbacks,
  initialError: string | null = null
): LoginFormController {
  let mode: AuthMode = 'login';
  let busy = false;

  const overlay = document.createElement('div');
  overlay.className = 'fwm-auth-overlay';

  const card = document.createElement('div');
  card.className = 'fwm-auth-card';

  const title = document.createElement('h1');
  title.className = 'fwm-auth-title';
  title.textContent = 'Farma w mieście';

  const tabs = document.createElement('div');
  tabs.className = 'fwm-auth-tabs';

  const loginTab = document.createElement('button');
  loginTab.type = 'button';
  loginTab.className = 'fwm-auth-tab fwm-auth-tab--active';
  loginTab.textContent = 'Zaloguj';

  const registerTab = document.createElement('button');
  registerTab.type = 'button';
  registerTab.className = 'fwm-auth-tab';
  registerTab.textContent = 'Załóż konto';

  tabs.append(loginTab, registerTab);

  const form = document.createElement('form');
  form.className = 'fwm-auth-form';

  const usernameLabel = document.createElement('label');
  usernameLabel.className = 'fwm-auth-label';
  usernameLabel.textContent = 'Nazwa użytkownika';

  const usernameInput = document.createElement('input');
  usernameInput.type = 'text';
  usernameInput.className = 'fwm-auth-input';
  usernameInput.autocomplete = 'username';
  usernameInput.required = true;
  usernameLabel.appendChild(usernameInput);

  const passwordLabel = document.createElement('label');
  passwordLabel.className = 'fwm-auth-label';
  passwordLabel.textContent = 'Hasło';

  const passwordInput = document.createElement('input');
  passwordInput.type = 'password';
  passwordInput.className = 'fwm-auth-input';
  passwordInput.autocomplete = 'current-password';
  passwordInput.required = true;
  passwordLabel.appendChild(passwordInput);

  const errorBox = document.createElement('div');
  errorBox.className = 'fwm-auth-error';
  errorBox.style.display = 'none';

  const submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'fwm-btn fwm-btn--primary fwm-auth-submit';
  submitBtn.textContent = 'Zaloguj';

  form.append(usernameLabel, passwordLabel, errorBox, submitBtn);
  card.append(title, tabs, form);
  overlay.appendChild(card);
  uiRoot.appendChild(overlay);

  const setError = (message: string | null): void => {
    if (!message) {
      errorBox.textContent = '';
      errorBox.style.display = 'none';
      return;
    }
    errorBox.textContent = message;
    errorBox.style.display = 'block';
  };

  const syncControls = (): void => {
    loginTab.disabled = busy;
    registerTab.disabled = busy;
    usernameInput.disabled = busy;
    passwordInput.disabled = busy;
    submitBtn.disabled = busy;

    loginTab.classList.toggle('fwm-auth-tab--active', mode === 'login');
    registerTab.classList.toggle('fwm-auth-tab--active', mode === 'register');
    passwordInput.autocomplete =
      mode === 'login' ? 'current-password' : 'new-password';

    if (busy) {
      submitBtn.textContent =
        mode === 'login' ? 'Logowanie...' : 'Zakładanie konta...';
    } else {
      submitBtn.textContent = mode === 'login' ? 'Zaloguj' : 'Załóż konto';
    }
  };

  const setBusy = (nextBusy: boolean): void => {
    busy = nextBusy;
    syncControls();
  };

  const switchMode = (nextMode: AuthMode): void => {
    if (busy || mode === nextMode) return;
    mode = nextMode;
    setError(null);
    syncControls();
  };

  loginTab.addEventListener('click', () => switchMode('login'));
  registerTab.addEventListener('click', () => switchMode('register'));

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;

    const username = usernameInput.value.trim();
    const password = passwordInput.value;

    const validationError = validateCredentials(username, password);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    void callbacks.onSubmit(mode, username, password);
  });

  if (initialError) {
    setError(initialError);
  }
  syncControls();

  return {
    setError,
    setBusy,
    focusUsername: () => usernameInput.focus(),
    destroy: () => overlay.remove(),
  };
}