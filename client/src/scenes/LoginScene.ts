import Phaser from 'phaser';
import { getAuthErrorMessage } from '../ui/authMessages';
import { login, register } from '../net/authApi';
import { createLoginForm, type LoginFormController } from '../ui/loginForm';

export const TOKEN_STORAGE_KEY = 'token';
export const USERNAME_STORAGE_KEY = 'username';

export interface LoginSceneInitData {
  errorMessage?: string;
}

export class LoginScene extends Phaser.Scene {
  private form: LoginFormController | null = null;
  private initialError: string | null = null;

  constructor() {
    super({ key: 'LoginScene' });
  }

  init(data?: LoginSceneInitData): void {
    this.initialError = data?.errorMessage ?? null;
  }

  create(): void {
    const uiRoot = document.getElementById('ui') ?? document.body;

    this.form = createLoginForm(
      uiRoot,
      {
        onSubmit: async (mode, username, password) => {
          this.form?.setBusy(true);
          try {
            const response =
              mode === 'login'
                ? await login({ username, password })
                : await register({ username, password });

            localStorage.setItem(TOKEN_STORAGE_KEY, response.token);
            localStorage.setItem(USERNAME_STORAGE_KEY, response.username);

            this.scene.start('FarmScene', { token: response.token });
          } catch (err) {
            this.form?.setError(getAuthErrorMessage(err));
            this.form?.setBusy(false);
          }
        },
      },
      this.initialError
    );

    this.form.focusUsername();

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.form?.destroy();
      this.form = null;
    });
  }
}