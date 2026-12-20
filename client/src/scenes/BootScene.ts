import Phaser from 'phaser';
import { USE_MOCK } from '../env';
import { TOKEN_STORAGE_KEY } from './LoginScene';

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  create(): void {
    const { width, height } = this.scale;

    this.add
      .text(width / 2, height / 2, 'Ładowanie...', {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '28px',
        color: '#e8f5e9',
      })
      .setOrigin(0.5);

    if (USE_MOCK) {
      this.scene.start('FarmScene');
      return;
    }

    const token =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(TOKEN_STORAGE_KEY)
        : null;

    if (token && token.length > 0) {
      this.scene.start('FarmScene', { token });
    } else {
      this.scene.start('LoginScene');
    }
  }
}